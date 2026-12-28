package dev.utopia.nowplaying;

import android.content.Context;
import android.database.SQLException;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import java.util.List;
import java.util.function.Consumer;

/**
 * 聴き終えたと判定した曲を端末に保存し、まとめて送る。設定がオフの間は DB もスレッドも作らない。
 * 注記のないメソッドは再生状態を見張るスレッドで呼ぶ。送信は、再生状態の通知を待たせないよう専用のスレッドで行う。
 */
final class ListenHistory {
    enum Problem { NONE, STORAGE, UPLOAD }

    private static final long CHECKPOINT_INTERVAL_MS = 30_000;
    private static final long CHANGE_INTERVAL_MS = 2_000;

    private final Settings settings;
    private final MusicApi api;
    private final ListenQueue queue;
    private final Runnable onStatusChanged;
    private final Consumer<String> onUnauthorized;
    private final Runnable upload = this::upload;

    private ListenTracker tracker;
    private Playback lastPlayback;
    private long savedAt;
    private Handler uploader;
    /** uploader のスレッドでだけ使う。 */
    private final ListenUploadPolicy policy = new ListenUploadPolicy();

    private volatile int pending;
    private volatile boolean storageFailed;
    private volatile boolean uploadFailed;

    ListenHistory(
            Context context,
            Settings settings,
            MusicApi api,
            Runnable onStatusChanged,
            Consumer<String> onUnauthorized) {
        this.settings = settings;
        this.api = api;
        this.onStatusChanged = onStatusChanged;
        this.onUnauthorized = onUnauthorized;
        queue = new ListenQueue(context);
    }

    /** どのスレッドからでも呼べる。 */
    int pending() {
        return pending;
    }

    /** どのスレッドからでも呼べる。 */
    Problem problem() {
        if (storageFailed) return Problem.STORAGE;
        return uploadFailed && pending > 0 ? Problem.UPLOAD : Problem.NONE;
    }

    /** 残っている記録の送信を再開する。設定がオフなら、消し終える前にプロセスが終わった分を消す。 */
    void resume() {
        if (!settings.historyEnabled()) {
            if (queue.exists()) clear();
            return;
        }
        try {
            updatePending();
            requestUpload();
        } catch (SQLException e) {
            reportStorage(true);
        }
    }

    void clear() {
        tracker = null;
        lastPlayback = null;
        try {
            queue.clear();
            updatePending();
            reportStorage(false);
        } catch (SQLException e) {
            reportStorage(true);
        }
    }

    /** 今の再生状態を伝える。再生していなければ playback と player は null。 */
    void observe(Playback playback, String player, long elapsedMs, long wallMs) {
        if (!settings.historyEnabled()) {
            tracker = null;
            return;
        }
        try {
            if (tracker == null) {
                tracker = ListenTracker.restore(queue.checkpoint());
                savedAt = elapsedMs - CHECKPOINT_INTERVAL_MS;
            }
            String item = tracker.observe(playback, player, elapsedMs, wallMs);
            if (item != null || shouldSave(playback, elapsedMs)) {
                queue.save(item, tracker.checkpoint());
                savedAt = elapsedMs;
                reportStorage(false);
            }
            lastPlayback = playback;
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
        if (pending == 0 || !canUpload()) return;
        if (uploader == null) {
            HandlerThread thread = new HandlerThread("listen-upload");
            thread.start();
            uploader = new Handler(thread.getLooper());
        }
        uploader.removeCallbacks(upload);
        uploader.post(upload);
    }

    private boolean canUpload() {
        return settings.historyEnabled() && settings.mode() == Settings.Mode.ON;
    }

    /** uploader のスレッドで動く。 */
    private void upload() {
        uploader.removeCallbacks(upload);
        long wait = policy.nextAttemptAt() - SystemClock.elapsedRealtime();
        if (wait > 0) {
            uploader.postDelayed(upload, wait);
            return;
        }
        try {
            List<ListenQueue.Entry> batch = queue.nextBatch(policy.batchLimit());
            String token = settings.token();
            if (batch.isEmpty() || !canUpload()) return;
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
        pending = queue.count();
        onStatusChanged.run();
    }

    private void reportStorage(boolean failed) {
        if (storageFailed == failed) return;
        storageFailed = failed;
        onStatusChanged.run();
    }
}
