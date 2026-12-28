package dev.utopia.nowplaying;

import java.util.Locale;
import java.util.Objects;

/** 再生中の 1 曲。位置は updatedAt（elapsedRealtime）時点の値で、以後は速度から計算する。 */
final class Playback {
    private static final double MIN_SPEED = 0.1;
    private static final double MAX_SPEED = 8;
    private static final long SEEK_THRESHOLD_MS = 2_000;

    private final String title;
    private final String artist;
    private final Long durationMs;
    private final Long positionMs;
    private final long updatedAt;
    private final double speed;

    private Playback(
            String title, String artist, Long durationMs, Long positionMs, long updatedAt, double speed) {
        this.title = title;
        this.artist = artist;
        this.durationMs = durationMs;
        this.positionMs = positionMs;
        this.updatedAt = updatedAt;
        this.speed = speed;
    }

    /** プレーヤーの申告値から作る。曲名かアーティスト名が無い、または再生が進んでいなければ null。 */
    static Playback fromPlayer(
            String title, String artist, long durationMs, long positionMs, long updatedAt, float speed) {
        if (title == null || title.trim().isEmpty()) return null;
        if (artist == null || artist.trim().isEmpty()) return null;
        // 音声フォーカスを一時的に失った間などは、再生中のまま速度 0 を申告するプレーヤーがある。
        if (!(speed > 0)) return null;
        double rounded = Math.round(speed * 100) / 100.0;
        return new Playback(
                title.trim(),
                artist.trim(),
                durationMs > 0 ? durationMs : null,
                positionMs >= 0 && updatedAt > 0 ? positionMs : null,
                updatedAt,
                Math.max(MIN_SPEED, Math.min(MAX_SPEED, rounded)));
    }

    Long positionAt(long now) {
        if (positionMs == null) return null;
        long position = positionMs + Math.round(Math.max(0, now - updatedAt) * speed);
        return durationMs == null ? position : Math.min(position, durationMs);
    }

    /** other から計算できる状態と同じか。異なれば、曲の切り替えかシークか速度変更があった。 */
    boolean continues(Playback other, long now) {
        if (other == null
                || !title.equals(other.title)
                || !artist.equals(other.artist)
                || !Objects.equals(durationMs, other.durationMs)
                || speed != other.speed) {
            return false;
        }
        Long mine = positionAt(now);
        Long theirs = other.positionAt(now);
        if (mine == null || theirs == null) return mine == theirs;
        return Math.abs(mine - theirs) <= SEEK_THRESHOLD_MS;
    }

    String toJson(long now) {
        return "{\"title\":" + quote(title)
                + ",\"artist\":" + quote(artist)
                + ",\"durationMs\":" + durationMs
                + ",\"positionMs\":" + positionAt(now)
                + ",\"speed\":" + speed
                + "}";
    }

    private static String quote(String value) {
        StringBuilder json = new StringBuilder("\"");
        for (char c : value.toCharArray()) {
            if (c == '"' || c == '\\') json.append('\\').append(c);
            else if (c < 0x20) json.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
            else json.append(c);
        }
        return json.append('"').toString();
    }
}
