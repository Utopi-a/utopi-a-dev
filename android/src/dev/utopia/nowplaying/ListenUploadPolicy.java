package dev.utopia.nowplaying;

/**
 * 未送信の履歴を何件ずつ、いつ送るかを決める。通信も時計も持たず、時刻は elapsedRealtime で受け取る。
 * 1 つのスレッドから使う。
 */
final class ListenUploadPolicy {
    enum Outcome { SENT, SPLIT, REJECTED, RETRY, UNAUTHORIZED }

    static final int MAX_BATCH = 25;
    static final long MIN_BACKOFF_MS = 60_000;
    static final long MAX_BACKOFF_MS = 15 * 60_000;

    private static final int BAD_REQUEST = 400;
    private static final int PAYLOAD_TOO_LARGE = 413;

    private int batchLimit = MAX_BATCH;
    private int failures;
    private long nextAttemptAt;

    int batchLimit() {
        return batchLimit;
    }

    long nextAttemptAt() {
        return nextAttemptAt;
    }

    Outcome finish(int status, int batchSize, long now) {
        if (status == MusicApi.UNAUTHORIZED) return Outcome.UNAUTHORIZED;
        if (status == MusicApi.OK) {
            batchLimit = MAX_BATCH;
            failures = 0;
            return Outcome.SENT;
        }
        boolean rejected = status == BAD_REQUEST || status == PAYLOAD_TOO_LARGE;
        // サーバーは 1 件でも不正なら全件を断るので、半分ずつに分けて原因の 1 件を探す。
        if (rejected && batchSize > 1) {
            batchLimit = batchSize / 2;
            return Outcome.SPLIT;
        }
        retryLater(now);
        return rejected ? Outcome.REJECTED : Outcome.RETRY;
    }

    void retryLater(long now) {
        nextAttemptAt = now + Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS << Math.min(failures, 4));
        failures++;
    }
}
