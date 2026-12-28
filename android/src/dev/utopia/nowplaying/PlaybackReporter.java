package dev.utopia.nowplaying;

/**
 * いつ何を送るかを決める。通信も時計も持たず、時刻はすべて elapsedRealtime で受け取る。
 * 1 つのスレッドから使う。
 */
final class PlaybackReporter {
    enum Delivery { WAITING, SHARING, FAILING }

    static final long NEVER = Long.MAX_VALUE;
    static final long SETTLE_MS = 1_000;
    static final long MIN_INTERVAL_MS = 2_000;
    static final long HEARTBEAT_MS = 30_000;
    static final long RETRY_MS = 10_000;
    /** サーバーが最後の更新から表示を消すまでの時間。 */
    static final long SERVER_TTL_MS = 75_000;

    private Playback current;
    /** 最後に送った内容。応答を受け取れなくても届いた可能性があるため、送信前に記録する。 */
    private Playback published;
    private long publishedAt;
    private long changedAt = NEVER;
    private long attemptedAt = -RETRY_MS;
    private boolean failed;

    /** 今の再生状態を伝える。再生していなければ null。 */
    void observe(Playback playback, long now) {
        current = playback;
        if (current == null && published != null && now >= publishedAt + SERVER_TTL_MS) forget();
        boolean unchanged = current == null ? published == null : current.continues(published, now);
        if (unchanged) changedAt = NEVER;
        else if (changedAt == NEVER) changedAt = now;
    }

    /** 次に送る時刻。送るものがなければ NEVER。 */
    long nextAttemptAt() {
        if (current == null && published == null) return NEVER;
        if (failed) return attemptedAt + RETRY_MS;
        if (changedAt == NEVER) return publishedAt + HEARTBEAT_MS;
        return Math.max(changedAt + SETTLE_MS, attemptedAt + MIN_INTERVAL_MS);
    }

    /** 送信を始める。返した曲を送り、null なら停止を送る。結果は finishAttempt で伝える。 */
    Playback beginAttempt(long now) {
        attemptedAt = now;
        changedAt = NEVER;
        if (current != null) {
            published = current;
            publishedAt = now;
        }
        return current;
    }

    void finishAttempt(boolean succeeded) {
        failed = !succeeded;
        if (succeeded && current == null) forget();
    }

    /** サーバーに残っているものはないとみなす。 */
    void forget() {
        published = null;
        failed = false;
    }

    Delivery delivery() {
        if (published == null) return Delivery.WAITING;
        return failed ? Delivery.FAILING : Delivery.SHARING;
    }
}
