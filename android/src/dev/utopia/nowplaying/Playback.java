package dev.utopia.nowplaying;

import java.util.Locale;
import java.util.Objects;

/** 再生中の 1 曲。位置は updatedAt（elapsedRealtime）時点の値で、以後は速度から計算する。 */
final class Playback {
    private static final double MIN_SPEED = 0.1;
    private static final double MAX_SPEED = 8;
    private static final int MAX_TEXT_LENGTH = 500;
    private static final long MAX_MILLISECONDS = Integer.MAX_VALUE;
    private static final long SEEK_THRESHOLD_MS = 2_000;

    final String title;
    final String artist;
    final Long durationMs;
    private final Long positionMs;
    private final long updatedAt;
    final double speed;

    private Playback(
            String title, String artist, Long durationMs, Long positionMs, long updatedAt, double speed) {
        this.title = title;
        this.artist = artist;
        this.durationMs = durationMs;
        this.positionMs = positionMs;
        this.updatedAt = updatedAt;
        this.speed = speed;
    }

    /** プレーヤーの申告値から作る。曲名かアーティスト名をサーバーが受け付けない、または再生が進んでいなければ null。 */
    static Playback fromPlayer(
            String title, String artist, long durationMs, long positionMs, long updatedAt, float speed) {
        String validTitle = parseText(title);
        String validArtist = parseText(artist);
        if (validTitle == null || validArtist == null) return null;
        // 音声フォーカスを一時的に失った間などは、再生中のまま速度 0 を申告するプレーヤーがある。
        if (!(speed > 0)) return null;
        double rounded = Math.round(speed * 100) / 100.0;
        return new Playback(
                validTitle,
                validArtist,
                durationMs > 0 && durationMs <= MAX_MILLISECONDS ? durationMs : null,
                positionMs >= 0 && positionMs <= MAX_MILLISECONDS && updatedAt > 0 ? positionMs : null,
                updatedAt,
                Math.max(MIN_SPEED, Math.min(MAX_SPEED, rounded)));
    }

    private static String parseText(String value) {
        if (value == null || value.indexOf('\0') >= 0) return null;
        int start = 0;
        int end = value.length();
        while (start < end && isTrimmed(value.charAt(start))) start++;
        while (start < end && isTrimmed(value.charAt(end - 1))) end--;
        return start == end || end - start > MAX_TEXT_LENGTH ? null : value.substring(start, end);
    }

    /** サーバーの trim は全角空白なども除く。String.trim だけでは、それだけの曲名が 400 になり続ける。 */
    private static boolean isTrimmed(char c) {
        return c <= ' ' || Character.isSpaceChar(c) || c == '\ufeff';
    }

    Long positionAt(long now) {
        if (positionMs == null) return null;
        long limit = durationMs == null ? MAX_MILLISECONDS : durationMs;
        return Math.round(Math.min(limit, positionMs + Math.max(0, now - updatedAt) * speed));
    }

    boolean isSameTrack(Playback other) {
        return other != null && title.equals(other.title) && artist.equals(other.artist);
    }

    /** other から計算できる状態と同じか。異なれば、曲の切り替えかシークか速度変更があった。 */
    boolean continues(Playback other, long now) {
        if (!isSameTrack(other)
                || !Objects.equals(durationMs, other.durationMs)
                || speed != other.speed) {
            return false;
        }
        Long mine = positionAt(now);
        Long theirs = other.positionAt(now);
        if (mine == null || theirs == null) return mine == theirs;
        return Math.abs(mine - theirs) <= SEEK_THRESHOLD_MS;
    }

    /** artworkJpeg は画像の Base64 か PlaybackReporter.KEEP_ARTWORK。画像を送らなければ null。 */
    String toJson(long now, String artworkJpeg) {
        return "{\"title\":" + quote(title)
                + ",\"artist\":" + quote(artist)
                + ",\"durationMs\":" + durationMs
                + ",\"positionMs\":" + positionAt(now)
                + ",\"speed\":" + speed
                + (artworkJpeg == null ? "" : ",\"artworkJpeg\":" + quote(artworkJpeg))
                + "}";
    }

    static String quote(String value) {
        StringBuilder json = new StringBuilder("\"");
        for (char c : value.toCharArray()) {
            if (c == '"' || c == '\\') json.append('\\').append(c);
            else if (c < 0x20) json.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
            else json.append(c);
        }
        return json.append('"').toString();
    }
}
