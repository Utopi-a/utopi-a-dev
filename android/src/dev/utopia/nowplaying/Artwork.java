package dev.utopia.nowplaying;

import java.util.Base64;

/** 再生アプリが出しているジャケット。jpeg は Base64。 */
final class Artwork {
    /** 1 辺の上限と品質を受け取り、JPEG を返す。作れなければ null。 */
    interface Compressor {
        byte[] compress(int maxEdge, int quality);
    }

    static final int MAX_EDGE = 192;
    /**
     * サーバーの画像の上限は 8192 バイトだが、本文全体の上限（16 KiB）もある。
     * 曲名とアーティスト名が最も長くなる 1 文字 6 バイトの 500 文字ずつでも収まる値にする。
     */
    static final int MAX_JPEG_BYTES = 7_680;

    private static final int[] EDGES = {MAX_EDGE, 144, 96};
    private static final int[] QUALITIES = {85, 70, 55, 40};

    final Player player;
    final String jpeg;

    Artwork(Player player, String jpeg) {
        this.player = player;
        this.jpeg = jpeg;
    }

    boolean isSameAs(Artwork other) {
        return other != null && player.equals(other.player) && jpeg.equals(other.jpeg);
    }

    /** 上限に収まる中で最も大きく高品質な JPEG を Base64 にする。収まらなければ null。 */
    static String encode(Compressor compressor) {
        for (int edge : EDGES) {
            for (int quality : QUALITIES) {
                byte[] jpeg = compressor.compress(edge, quality);
                if (jpeg == null) return null;
                if (jpeg.length <= MAX_JPEG_BYTES) return Base64.getEncoder().encodeToString(jpeg);
            }
        }
        return null;
    }
}
