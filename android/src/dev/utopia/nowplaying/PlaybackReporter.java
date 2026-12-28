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
    /** 直前の成功時と同じ画像を使い続けるよう、サーバーに頼む値。 */
    static final String KEEP_ARTWORK = "keep";
    /** サーバーが画像を消した後に KEEP_ARTWORK が届かないよう、通信にかかる時間を SERVER_TTL_MS から除く。 */
    private static final long KEEP_ARTWORK_MS = SERVER_TTL_MS - 20_000;

    private Playback current;
    private Artwork currentArtwork;
    /** 最後に送った内容。応答を受け取れなくても届いた可能性があるため、送信前に記録する。 */
    private Playback published;
    private Artwork publishedArtwork;
    /** 次も同じ画像なら、送り直さずに KEEP_ARTWORK で済ませるか。 */
    private boolean artworkSettled;
    /** サーバーにないと分かった publishedArtwork を、もう送り直すと決めたか。サーバーが扱えない画像を送り続けないために使う。 */
    private boolean artworkRetried;
    private String artworkToSend;
    private long publishedAt;
    private long changedAt = NEVER;
    private long attemptedAt = -RETRY_MS;
    private boolean failed;

    /** 今の再生状態を伝える。再生していなければ playback は null。送る画像がなければ artwork は null。 */
    void observe(Playback playback, Artwork artwork, long now) {
        current = playback;
        currentArtwork = artwork;
        if (current == null && published != null && now >= publishedAt + SERVER_TTL_MS) forget();
        boolean unchanged =
                current == null
                        ? published == null
                        : current.continues(published, now) && isArtworkPublished();
        if (unchanged) changedAt = NEVER;
        else if (changedAt == NEVER) changedAt = now;
    }

    private boolean isArtworkPublished() {
        return currentArtwork == null
                ? publishedArtwork == null
                : currentArtwork.isSameAs(publishedArtwork);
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
            boolean sameArtwork = isArtworkPublished() && current.isSameTrack(published);
            if (!sameArtwork) artworkRetried = false;
            boolean keepsArtwork =
                    artworkSettled && sameArtwork && now < publishedAt + KEEP_ARTWORK_MS;
            if (currentArtwork == null) artworkToSend = null;
            else artworkToSend = keepsArtwork ? KEEP_ARTWORK : currentArtwork.jpeg;
            published = current;
            publishedArtwork = currentArtwork;
            publishedAt = now;
        }
        return current;
    }

    /** beginAttempt が返した曲と一緒に送る artworkJpeg の値。なければ null。 */
    String artworkToSend() {
        return artworkToSend;
    }

    /** artworkMissing は、再生状態は届いたが画像がサーバーにないとき true。次の定期送信かシークで一度だけ送り直す。 */
    void finishAttempt(boolean succeeded, boolean artworkMissing) {
        failed = !succeeded;
        artworkSettled = succeeded && (!artworkMissing || artworkRetried);
        if (succeeded) artworkRetried = artworkMissing;
        if (succeeded && current == null) forget();
    }

    /** サーバーに残っているものはないとみなす。 */
    void forget() {
        published = null;
        publishedArtwork = null;
        artworkSettled = false;
        failed = false;
    }

    Delivery delivery() {
        if (published == null) return Delivery.WAITING;
        return failed ? Delivery.FAILING : Delivery.SHARING;
    }
}
