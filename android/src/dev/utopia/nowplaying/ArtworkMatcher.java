package dev.utopia.nowplaying;

/**
 * 曲名と一緒に届いた画像が、その曲のものかを見分ける。
 * 曲名だけを先に切り替え、少しの間は前の曲の画像を出し続けるプレーヤーがある。
 */
final class ArtworkMatcher {
    static final long NEVER = Long.MAX_VALUE;
    /** 前の曲と同じ画像を、同じアルバムの画像とみなすまでの時間。 */
    static final long GRACE_MS = 5_000;

    private Player player;
    private Playback track;
    private String lastJpeg;
    private String previousTrackJpeg;
    private long graceEndsAt;
    private long recheckAt = NEVER;

    /** jpeg は playback と同時に読んだ画像。今の曲の画像として送ってよければ返す。 */
    Artwork match(Player player, Playback playback, String jpeg, long now) {
        recheckAt = NEVER;
        if (playback == null) return null;
        if (!player.equals(this.player) || !playback.isSameTrack(track)) {
            previousTrackJpeg = lastJpeg;
            graceEndsAt = now + GRACE_MS;
        }
        this.player = player;
        track = playback;
        if (jpeg == null) return null;
        lastJpeg = jpeg;
        if (jpeg.equals(previousTrackJpeg) && now < graceEndsAt) {
            recheckAt = graceEndsAt;
            return null;
        }
        return new Artwork(player, jpeg);
    }

    /** 保留中の画像を確かめ直す時刻。なければ NEVER。 */
    long recheckAt() {
        return recheckAt;
    }
}
