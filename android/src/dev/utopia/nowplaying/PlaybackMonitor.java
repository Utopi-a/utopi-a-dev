package dev.utopia.nowplaying;

import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.service.notification.NotificationListenerService;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;

/**
 * 対象アプリの再生状態を見張って送る。状態の読み取りも再生状態の通信も 1 本のスレッドで順に行う。
 * サービスの終了後に停止を送り切れるよう、サービスではなくプロセスに持たせる。
 */
final class PlaybackMonitor {
    /** 1 回の観測で読んだ内容と、そのときの許可。 */
    private static final class Observation {
        final Playback playback;
        final Artwork artwork;
        final Map<Player, Long> grants;

        Observation(Playback playback, Artwork artwork, Map<Player, Long> grants) {
            this.playback = playback;
            this.artwork = artwork;
            this.grants = grants;
        }
    }

    private static PlaybackMonitor instance;

    private final Settings settings;
    private final PlayerSharing sharing;
    private final MusicApi api = new MusicApi();
    private final PlaybackReporter reporter = new PlaybackReporter();
    private final ArtworkReader artworkReader = new ArtworkReader();
    private final ArtworkMatcher artworkMatcher = new ArtworkMatcher();
    private final ListenHistory history;
    private final MediaSessionManager sessions;
    private final NotificationManager notifications;
    private final ComponentName listener;
    private final Handler worker;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<MediaController> controllers = new ArrayList<>();
    private final Runnable tick = this::tick;
    private final MediaSessionManager.OnActiveSessionsChangedListener sessionsListener =
            active -> syncSessions();
    private final MediaController.Callback controllerCallback =
            new MediaController.Callback() {
                @Override
                public void onPlaybackStateChanged(PlaybackState state) {
                    refresh();
                }

                @Override
                public void onMetadataChanged(MediaMetadata metadata) {
                    refresh();
                }

                @Override
                public void onSessionDestroyed() {
                    syncSessions();
                }
            };

    /** 接続中のサービスに、フォアグラウンドを保つかを伝える先。切断中は null。main スレッドでだけ書き換える。 */
    private volatile Consumer<Boolean> attachedService;
    private boolean watching;
    private volatile PlaybackReporter.Delivery delivery = PlaybackReporter.Delivery.WAITING;
    /** main スレッドでだけ読み書きする。 */
    private Runnable statusListener;
    /** 進行中の確認を表す。turnOff の後に届いた結果を捨てられるよう、確認ごとに作る。main スレッドでだけ読み書きする。 */
    private Object validation;
    /** まだ画面に出していない確認の失敗。なければ OK。main スレッドでだけ読み書きする。 */
    private int validationFailure = MusicApi.OK;

    static synchronized PlaybackMonitor get(Context context) {
        if (instance == null) instance = new PlaybackMonitor(context.getApplicationContext());
        return instance;
    }

    private PlaybackMonitor(Context context) {
        settings = new Settings(context);
        sharing = settings.playerSharing();
        sessions = context.getSystemService(MediaSessionManager.class);
        notifications = context.getSystemService(NotificationManager.class);
        listener = new ComponentName(context, MediaListenerService.class);
        HandlerThread thread = new HandlerThread("playback-monitor");
        thread.start();
        worker = new Handler(thread.getLooper());
        history =
                new ListenHistory(
                        context,
                        settings,
                        sharing,
                        api,
                        worker,
                        this::notifyStatus,
                        token -> worker.post(() -> rejectToken(token)));
        worker.post(history::resume);
    }

    PlaybackReporter.Delivery delivery() {
        return delivery;
    }

    ListenConsent.State historyState() {
        return history.state();
    }

    int pendingListens() {
        return history.pending();
    }

    int sendableListens() {
        return history.sendable();
    }

    /** 選べるアプリ。初めから共有していた 2 つと、共有中に見つけたアプリ、オン・オフを選んだことのあるアプリ。後の変更は反映されない。 */
    Set<Player> knownPlayers() {
        return sharing.known();
    }

    boolean shares(Player player) {
        return sharing.grants().containsKey(player);
    }

    boolean sharesNothing() {
        return sharing.grants().isEmpty();
    }

    /** main スレッドで呼ぶ。すぐに反映する。オフを端末に保存できず、次の起動でオンに戻りうるなら false を返す。 */
    boolean setShared(Player player, boolean shared) {
        sharing.set(player, shared);
        boolean saved = true;
        if (shared) settings.sharePlayer(player);
        else saved = settings.unsharePlayer(player);
        syncKeepAlive();
        worker.post(this::syncSessions);
        if (shared) worker.post(history::resume);
        return saved;
    }

    /** main スレッドで呼ぶ。戻り値は setShared と同じ。 */
    boolean setArtworkEnabled(boolean enabled) {
        boolean saved = true;
        if (enabled) settings.enableArtwork();
        else saved = settings.disableArtwork();
        worker.post(this::refresh);
        return saved;
    }

    ListenHistory.Problem historyProblem() {
        return history.problem();
    }

    /** オフにすると、未送信の記録も消す。消し終えるまではオンにできない。 */
    void setHistoryEnabled(boolean enabled) {
        if (!enabled) history.disable();
        else if (history.enable()) worker.post(this::refresh);
    }

    void setStatusListener(Runnable listener) {
        statusListener = listener;
    }

    /** main スレッドで呼ぶ。 */
    void attachService(Consumer<Boolean> service) {
        attachedService = service;
        connectionChanged();
    }

    /** main スレッドで呼ぶ。後からつながった別のサービスを切断扱いにしないよう、登録中のものだけを外す。 */
    void detachService(Consumer<Boolean> service) {
        if (attachedService != service) return;
        attachedService = null;
        connectionChanged();
    }

    private void connectionChanged() {
        syncKeepAlive();
        worker.post(this::syncSessions);
        notifyStatus();
    }

    boolean connected() {
        return attachedService != null;
    }

    boolean hasAccess() {
        return notifications.isNotificationListenerAccessGranted(listener);
    }

    /** 許可があるのに切断されていれば、つなぎ直すようシステムに頼む。 */
    void reconnect() {
        if (!connected() && hasAccess()) NotificationListenerService.requestRebind(listener);
        syncKeepAlive();
    }

    /** 通信中の worker を待たずに反映する。開始を断られたときに試し直せるよう、前回と同じ値でも伝える。 */
    private void syncKeepAlive() {
        main.post(
                () -> {
                    Consumer<Boolean> service = attachedService;
                    if (service == null) return;
                    service.accept(
                            KeepAlivePolicy.shouldStayForeground(
                                    connected(),
                                    settings.mode() == Settings.Mode.ON,
                                    !sharesNothing(),
                                    hasAccess()));
                });
    }

    boolean validating() {
        return validation != null;
    }

    /** 確認の失敗を一度だけ返す。なければ OK。 */
    int takeValidationFailure() {
        int failure = validationFailure;
        validationFailure = MusicApi.OK;
        return failure;
    }

    /** トークンを確かめ、通ったときだけ共有を始める。 */
    void turnOn(String token) {
        if (validating()) return;
        Object started = new Object();
        validation = started;
        validationFailure = MusicApi.OK;
        worker.post(
                () -> {
                    int status = api.validateToken(token);
                    main.post(() -> finishValidation(started, token, status));
                });
    }

    private void finishValidation(Object started, String token, int status) {
        if (validation != started) return;
        validation = null;
        validationFailure = status;
        if (status == MusicApi.OK) {
            settings.turnOn(token);
            syncKeepAlive();
            worker.post(this::syncSessions);
            worker.post(history::resume);
        }
        notifyStatus();
    }

    void turnOff() {
        validation = null;
        validationFailure = MusicApi.OK;
        settings.turnOff();
        syncKeepAlive();
        worker.post(this::syncSessions);
    }

    private void syncSessions() {
        syncKeepAlive();
        List<MediaController> active = Collections.emptyList();
        boolean shouldWatch = connected() && settings.mode() == Settings.Mode.ON;
        try {
            if (shouldWatch && !watching) {
                sessions.addOnActiveSessionsChangedListener(sessionsListener, listener, worker);
            } else if (!shouldWatch && watching) {
                sessions.removeOnActiveSessionsChangedListener(sessionsListener);
            }
            watching = shouldWatch;
            if (watching) active = sessions.getActiveSessions(listener);
        } catch (SecurityException e) {
            // 接続の通知と前後して、設定画面でアクセスを取り消された。
            sessions.removeOnActiveSessionsChangedListener(sessionsListener);
            watching = false;
        }

        for (MediaController controller : controllers) controller.unregisterCallback(controllerCallback);
        controllers.clear();
        rememberPlayers(active);
        Map<Player, Long> grants = sharing.grants();
        for (MediaController controller : active) {
            if (!grants.containsKey(Player.fromPackage(controller.getPackageName()))) continue;
            controller.registerCallback(controllerCallback, worker);
            controllers.add(controller);
        }
        refresh();
    }

    /** 選んでいないアプリの曲を読まないよう、パッケージ名だけを見る。 */
    private void rememberPlayers(List<MediaController> active) {
        boolean found = false;
        for (MediaController controller : active) {
            Player player = Player.fromPackage(controller.getPackageName());
            if (player == null || !sharing.discover(player)) continue;
            settings.rememberPlayer(player);
            found = true;
        }
        if (found) notifyStatus();
    }

    private void refresh() {
        observe(SystemClock.elapsedRealtime());
        schedule();
    }

    private boolean canShare() {
        return connected() && settings.mode() == Settings.Mode.ON && hasAccess();
    }

    private Observation observe(long now) {
        // 画像の縮小にかかる時間で now とずれないよう、先に読む。
        long wallMs = System.currentTimeMillis();
        Player player = null;
        Playback playback = null;
        String jpeg = null;
        Map<Player, Long> grants = sharing.grants();
        // 停止の操作やアプリのオフより前に予約された送信が、操作の後に曲を送らないようにする。
        if (canShare()) {
            for (MediaController candidate : controllers) {
                Player candidatePlayer = Player.fromPackage(candidate.getPackageName());
                if (!grants.containsKey(candidatePlayer)) continue;
                PlaybackState state = candidate.getPlaybackState();
                if (state == null || state.getState() != PlaybackState.STATE_PLAYING) continue;
                MediaMetadata metadata = candidate.getMetadata();
                if (metadata == null) continue;
                playback = toPlayback(state, metadata);
                if (playback == null) continue;
                player = candidatePlayer;
                if (settings.artworkEnabled()) jpeg = artworkReader.read(metadata);
                break;
            }
        }
        Artwork artwork = artworkMatcher.match(player, playback, jpeg, now);
        reporter.observe(playback, artwork, now);
        history.observe(playback, player, grants, now, wallMs);
        return new Observation(playback, artwork, grants);
    }

    /** 観測した内容を今も送ってよいか。 */
    private boolean stillAllows(Observation observation) {
        return sharing.stillGrants(observation.grants)
                && (observation.playback == null || canShare())
                && (observation.artwork == null || settings.artworkEnabled());
    }

    private void schedule() {
        worker.removeCallbacks(tick);
        long at = Math.min(reporter.nextAttemptAt(), artworkMatcher.recheckAt());
        if (at != PlaybackReporter.NEVER) {
            worker.postDelayed(tick, Math.max(0, at - SystemClock.elapsedRealtime()));
        }
        PlaybackReporter.Delivery latest = reporter.delivery();
        if (latest == delivery) return;
        delivery = latest;
        notifyStatus();
    }

    private void notifyStatus() {
        main.post(
                () -> {
                    if (statusListener != null) statusListener.run();
                });
    }

    private void tick() {
        long now = SystemClock.elapsedRealtime();
        Observation observation = observe(now);
        // 観測は MediaSession や DB、画像の縮小を待つことがある。その間にオフにされていたら送らず、schedule ですぐに観測し直す。
        if (now >= reporter.nextAttemptAt() && stillAllows(observation)) send(now);
        schedule();
    }

    private void send(long now) {
        String token = settings.token();
        Playback playback = reporter.beginAttempt(now);
        MusicApi.Response response =
                playback == null
                        ? api.sendStop(token)
                        : api.sendPlayback(
                                token, playback.toJson(now, reporter.artworkToSend()));
        reporter.finishAttempt(response.status == MusicApi.OK, response.artworkMissing);
        if (response.status == MusicApi.UNAUTHORIZED) rejectToken(token);
    }

    private void rejectToken(String token) {
        reporter.forget();
        // 応答を待つ間に、別のトークンで共有が始まっていることがある。
        if (settings.mode() == Settings.Mode.ON && token.equals(settings.token())) settings.reject();
        syncSessions();
        notifyStatus();
    }

    private static Playback toPlayback(PlaybackState state, MediaMetadata metadata) {
        return Playback.fromPlayer(
                metadata.getString(MediaMetadata.METADATA_KEY_TITLE),
                metadata.getString(MediaMetadata.METADATA_KEY_ARTIST),
                metadata.getLong(MediaMetadata.METADATA_KEY_DURATION),
                state.getPosition(),
                state.getLastPositionUpdateTime(),
                state.getPlaybackSpeed());
    }
}
