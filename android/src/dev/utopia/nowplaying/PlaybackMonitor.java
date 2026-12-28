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
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 対象アプリの再生状態を見張って送る。状態の読み取りも通信も 1 本のスレッドで順に行う。
 * サービスの終了後に停止を送り切れるよう、サービスではなくプロセスに持たせる。
 */
final class PlaybackMonitor {
    private static final Set<String> ALLOWED_PACKAGES =
            Collections.unmodifiableSet(
                    new HashSet<>(
                            Arrays.asList(
                                    "com.maxmpz.audioplayer", "app.morphe.android.apps.youtube.music")));

    private static PlaybackMonitor instance;

    private final Settings settings;
    private final MusicApi api = new MusicApi();
    private final PlaybackReporter reporter = new PlaybackReporter();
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

    private volatile boolean connected;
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
        sessions = context.getSystemService(MediaSessionManager.class);
        notifications = context.getSystemService(NotificationManager.class);
        listener = new ComponentName(context, MediaListenerService.class);
        HandlerThread thread = new HandlerThread("playback-monitor");
        thread.start();
        worker = new Handler(thread.getLooper());
    }

    PlaybackReporter.Delivery delivery() {
        return delivery;
    }

    void setStatusListener(Runnable listener) {
        statusListener = listener;
    }

    void setConnected(boolean connected) {
        this.connected = connected;
        worker.post(this::syncSessions);
        notifyStatus();
    }

    boolean connected() {
        return connected;
    }

    boolean hasAccess() {
        return notifications.isNotificationListenerAccessGranted(listener);
    }

    /** 許可があるのに切断されていれば、つなぎ直すようシステムに頼む。 */
    void reconnect() {
        if (!connected && hasAccess()) NotificationListenerService.requestRebind(listener);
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
            worker.post(this::syncSessions);
        }
        notifyStatus();
    }

    void turnOff() {
        validation = null;
        validationFailure = MusicApi.OK;
        settings.turnOff();
        worker.post(this::syncSessions);
    }

    private void syncSessions() {
        List<MediaController> active = Collections.emptyList();
        boolean shouldWatch = connected && settings.mode() == Settings.Mode.ON;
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
        for (MediaController controller : active) {
            if (!ALLOWED_PACKAGES.contains(controller.getPackageName())) continue;
            controller.registerCallback(controllerCallback, worker);
            controllers.add(controller);
        }
        refresh();
    }

    private void refresh() {
        reporter.observe(findPlaying(), SystemClock.elapsedRealtime());
        schedule();
    }

    private void schedule() {
        worker.removeCallbacks(tick);
        long at = reporter.nextAttemptAt();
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
        reporter.observe(findPlaying(), now);
        if (now >= reporter.nextAttemptAt()) send(now);
        schedule();
    }

    private void send(long now) {
        String token = settings.token();
        Playback playback = reporter.beginAttempt(now);
        int status =
                playback == null
                        ? api.sendStop(token)
                        : api.sendPlayback(token, playback.toJson(now));
        reporter.finishAttempt(status == MusicApi.OK);
        if (status == MusicApi.UNAUTHORIZED) {
            reporter.forget();
            // 応答を待つ間に、別のトークンで共有が始まっていることがある。
            if (settings.mode() == Settings.Mode.ON && token.equals(settings.token())) settings.reject();
            syncSessions();
            notifyStatus();
        }
    }

    private Playback findPlaying() {
        // 停止の操作より前に予約された送信が、操作の後に曲を送らないようにする。
        if (settings.mode() != Settings.Mode.ON) return null;
        for (MediaController controller : controllers) {
            PlaybackState state = controller.getPlaybackState();
            if (state == null || state.getState() != PlaybackState.STATE_PLAYING) continue;
            MediaMetadata metadata = controller.getMetadata();
            if (metadata == null) continue;
            Playback playback =
                    Playback.fromPlayer(
                            metadata.getString(MediaMetadata.METADATA_KEY_TITLE),
                            metadata.getString(MediaMetadata.METADATA_KEY_ARTIST),
                            metadata.getLong(MediaMetadata.METADATA_KEY_DURATION),
                            state.getPosition(),
                            state.getLastPositionUpdateTime(),
                            state.getPlaybackSpeed());
            if (playback != null) return playback;
        }
        return null;
    }
}
