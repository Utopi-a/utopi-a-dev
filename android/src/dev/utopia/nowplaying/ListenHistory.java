package dev.utopia.nowplaying;

import android.content.Context;
import android.database.SQLException;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import java.util.Collections;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * 聴き終えたと判定した曲を端末に保存し、まとめて送る。設定がオフの間は DB もスレッドも作らない。
 * 注記のないメソッドは再生状態を見張るスレッドで呼ぶ。送信は、再生状態の通知を待たせないよう専用のスレッドで行う。
 */
final class ListenHistory {
    enum Problem { NONE, STORAGE, UPLOAD }

    private static final long CHECKPOINT_INTERVAL_MS = 30_000;
    private static final long CHANGE_INTERVAL_MS = 2_000;
    private static final long CLEAR_RETRY_MS = 30_000;

    private final Settings settings;
    private final PlayerSharing sharing;
    private final MusicApi api;
    private final ListenQueue queue;
    private final ListenConsent consent;
    private final Handler worker;
    private final Runnable onStatusChanged;
    private final Consumer<String> onUnauthorized;
    private final Runnable upload = this::upload;
    private final Runnable clear = this::clear;

    private ListenTracker tracker;
    private Playback lastPlayback;
    private Map<Player, Long> lastGrants;
    private long savedAt;
    private Handler uploader;
    /** uploader のスレッドでだけ使う。 */
    private final ListenUploadPolicy policy = new ListenUploadPolicy();

    /** アプリごとの未送信の件数。まだ数えていなければ空。 */
    private volatile Map<Player, Integer> pending = Collections.emptyMap();
    private volatile boolean storageFailed;
    private volatile boolean uploadFailed;

    ListenHistory(
            Context context,
            Settings settings,
            PlayerSharing sharing,
            MusicApi api,
            Handler worker,
            Runnable onStatusChanged,
            Consumer<String> onUnauthorized) {
        this.settings = settings;
        this.sharing = sharing;
        lastGrants = sharing.grants();
        this.api = api;
        this.worker = worker;
        this.onStatusChanged = onStatusChanged;
        this.onUnauthorized = onUnauthorized;
        queue = new ListenQueue(context);
        consent = new ListenConsent(settings.historyEnabled(), queue.exists());
    }

    /** どのスレッドからでも呼べる。 */
    ListenConsent.State state() {
        return consent.state();
    }

    /** main スレッドで呼ぶ。前にオフにしたときの履歴を消し終えていなければ、何もせず false を返す。 */
    boolean enable() {
        if (!consent.enable()) return false;
        settings.enableHistory();
        return true;
    }

    /** main スレッドで呼ぶ。記録と送信をすぐに止め、残った履歴を後で消す。 */
    void disable() {
        if (!consent.disable()) return;
        storageFailed = false;
        settings.disableHistory();
        worker.post(clear);
    }

    /** どのスレッドからでも呼べる。 */
    int pending() {
        int total = 0;
        for (int count : pending.values()) total += count;
        return total;
    }

    /** pending のうち、共有がオンのアプリの件数。どのスレッドからでも呼べる。 */
    int sendable() {
        int total = 0;
        for (Player player : sharing.grants().keySet()) total += pending.getOrDefault(player, 0);
        return total;
    }

    /** player の未送信の履歴がないと確かめられているか。どのスレッドからでも呼べる。 */
    boolean hasNoPending(Player player) {
        return consent.state() != ListenConsent.State.ON || pending.getOrDefault(player, -1) == 0;
    }

    /** どのスレッドからでも呼べる。 */
    Problem problem() {
        if (storageFailed) return Problem.STORAGE;
        return uploadFailed && sendable() > 0 ? Problem.UPLOAD : Problem.NONE;
    }

    /** 残っている記録の送信を再開する。オフなら、消し終える前にプロセスが終わった分を消す。 */
    void resume() {
        clear();
        if (consent.state() != ListenConsent.State.ON) return;
        try {
            updatePending();
            requestUpload();
        } catch (SQLException e) {
            reportStorage(true);
        }
    }

    /** オフにした後の履歴を消す。消せるまで繰り返し、それまではオンに戻させない。 */
    private void clear() {
        worker.removeCallbacks(clear);
        if (consent.state() != ListenConsent.State.CLEARING) return;
        tracker = null;
        lastPlayback = null;
        boolean cleared = false;
        try {
            queue.clear();
            updatePending();
            // オフを書けていなければ、次の起動でオンに戻ってしまう。
            cleared = settings.disableHistory();
        } catch (SQLException e) {
            // 下で再試行する。
        }
        if (cleared) consent.finishClearing();
        else worker.postDelayed(clear, CLEAR_RETRY_MS);
        storageFailed = !cleared;
        onStatusChanged.run();
    }

    /** 今の再生状態を伝える。再生していなければ playback と player は null。player は grants に含まれるものに限る。 */
    void observe(
            Playback playback,
            Player player,
            Map<Player, Long> grants,
            long elapsedMs,
            long wallMs) {
        if (consent.state() != ListenConsent.State.ON) {
            tracker = null;
            return;
        }
        try {
            if (tracker == null) {
                tracker = ListenTracker.restore(queue.checkpoint());
                savedAt = elapsedMs - CHECKPOINT_INTERVAL_MS;
            }
            Player tracked = Player.fromPackage(tracker.player());
            Long grant = grants.get(tracked);
            if (grant == null || !grant.equals(lastGrants.get(tracked))) tracker.interrupt();
            String item =
                    tracker.observe(
                            playback, player == null ? null : player.packageName, elapsedMs, wallMs);
            if (item != null || shouldSave(playback, elapsedMs)) {
                queue.save(item, tracker.checkpoint());
                savedAt = elapsedMs;
                reportStorage(false);
            }
            lastPlayback = playback;
            lastGrants = grants;
            if (item != null) {
                updatePending();
                requestUpload();
            }
        } catch (SQLException e) {
            // 保存できなかった記録を送信済みと扱わないよう、最後に保存した途中経過からやり直す。
            tracker = null;
            reportStorage(true);
        }
    }

    private boolean shouldSave(Playback playback, long now) {
        if (playback == null) return lastPlayback != null;
        boolean changed = !playback.continues(lastPlayback, now);
        return now - savedAt >= (changed ? CHANGE_INTERVAL_MS : CHECKPOINT_INTERVAL_MS);
    }

    private void requestUpload() {
        if (sendable() == 0 || !canUpload(consent.generation())) return;
        if (uploader == null) {
            HandlerThread thread = new HandlerThread("listen-upload");
            thread.start();
            uploader = new Handler(thread.getLooper());
        }
        uploader.removeCallbacks(upload);
        uploader.post(upload);
    }

    private boolean canUpload(long generation) {
        return consent.allows(generation) && settings.mode() == Settings.Mode.ON;
    }

    /** uploader のスレッドで動く。 */
    private void upload() {
        uploader.removeCallbacks(upload);
        long wait = policy.nextAttemptAt() - SystemClock.elapsedRealtime();
        if (wait > 0) {
            uploader.postDelayed(upload, wait);
            return;
        }
        long generation = consent.generation();
        Map<Player, Long> grants = sharing.grants();
        try {
            List<ListenQueue.Entry> batch = queue.nextBatch(policy.batchLimit(), grants.keySet());
            String token = settings.token();
            if (batch.isEmpty() || !canUpload(generation)) return;
            // 読み出した後にオフにされたアプリの履歴を含むかもしれないので、選び直す。
            if (!sharing.stillGrants(grants)) {
                uploader.post(upload);
                return;
            }
            int status = api.sendListens(token, toJson(batch));
            // 応答を待つ間に設定が切られて記録が消えていても、同じ ID の行は二度と現れない。
            switch (policy.finish(status, batch.size(), SystemClock.elapsedRealtime())) {
                case SENT:
                    queue.delete(batch);
                    uploadFailed = false;
                    break;
                case REJECTED:
                    queue.recordRejection(batch.get(0));
                    uploadFailed = true;
                    break;
                case RETRY:
                    uploadFailed = true;
                    break;
                case UNAUTHORIZED:
                    onUnauthorized.accept(token);
                    return;
                case SPLIT:
                    break;
            }
            updatePending();
        } catch (SQLException e) {
            policy.retryLater(SystemClock.elapsedRealtime());
            reportStorage(true);
        }
        uploader.post(upload);
    }

    private static String toJson(List<ListenQueue.Entry> batch) {
        StringBuilder json = new StringBuilder("{\"listen_type\":\"import\",\"payload\":[");
        for (int i = 0; i < batch.size(); i++) {
            if (i > 0) json.append(',');
            json.append(batch.get(i).item);
        }
        return json.append("]}").toString();
    }

    /** 記録と送信の両方のスレッドから呼ぶため、数えてから代入するまでを分けない。 */
    private synchronized void updatePending() {
        Map<Player, Integer> counts = new EnumMap<>(Player.class);
        for (Player player : Player.values()) counts.put(player, queue.count(player));
        pending = counts;
        onStatusChanged.run();
    }

    private void reportStorage(boolean failed) {
        if (storageFailed == failed) return;
        storageFailed = failed;
        onStatusChanged.run();
    }
}
