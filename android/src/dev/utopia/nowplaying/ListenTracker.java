package dev.utopia.nowplaying;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

/**
 * 実際に聴いた長さを積算し、1 回の再生につき 1 件だけ ListenBrainz 形式の記録を作る。
 * 1 つのスレッドから使う。
 */
final class ListenTracker {
    private static final long MAX_REQUIRED_MS = 240_000;
    /** これより長く観測が途切れたら、その間も再生していたとはみなさない。 */
    private static final long MAX_GAP_MS = 90_000;
    /** 曲の先頭・末尾とみなす幅。 */
    private static final long EDGE_MS = 5_000;
    /** 端末の再起動は、壁時計と elapsedRealtime の進みの差で見分ける。 */
    private static final long CLOCK_SLACK_MS = 5_000;
    private static final String VERSION = "1";
    /** Playback が曲名とアーティスト名に許さない唯一の文字。 */
    private static final String SEPARATOR = "\0";

    /** 今の再生回。まだ何も聴いていなければ title は null。 */
    private String title;
    private String artist;
    private String player;
    private Long durationMs;
    private long startedAtWall;
    private long heardMs;
    private boolean counted;

    /** 最後に再生を確認した時点の状態。一時停止中は、止まった時点のまま動かさない。 */
    private boolean playing;
    private Long positionMs;
    private double speed;
    private long seenElapsed;
    private long seenWall;

    private boolean restored;

    private ListenTracker() {}

    /** checkpoint の戻り値から復元する。空文字か読めない値なら、何も聴いていない状態から始める。 */
    static ListenTracker restore(String checkpoint) {
        ListenTracker tracker = new ListenTracker();
        if (checkpoint.isEmpty()) return tracker;
        try {
            String[] fields =
                    new String(Base64.getDecoder().decode(checkpoint), StandardCharsets.UTF_8)
                            .split(SEPARATOR, -1);
            if (fields.length != 13 || !fields[0].equals(VERSION)) return tracker;
            ListenTracker saved = new ListenTracker();
            saved.title = fields[1];
            saved.artist = fields[2];
            saved.player = fields[3];
            saved.durationMs = parseNullable(fields[4]);
            saved.startedAtWall = Long.parseLong(fields[5]);
            saved.heardMs = Long.parseLong(fields[6]);
            saved.counted = Boolean.parseBoolean(fields[7]);
            saved.playing = Boolean.parseBoolean(fields[8]);
            saved.positionMs = parseNullable(fields[9]);
            saved.speed = Double.parseDouble(fields[10]);
            saved.seenElapsed = Long.parseLong(fields[11]);
            saved.seenWall = Long.parseLong(fields[12]);
            saved.restored = true;
            return saved;
        } catch (IllegalArgumentException e) {
            return tracker;
        }
    }

    private static Long parseNullable(String value) {
        return value.equals("null") ? null : Long.valueOf(value);
    }

    String checkpoint() {
        if (title == null) return "";
        String fields =
                String.join(
                        SEPARATOR,
                        VERSION,
                        title,
                        artist,
                        player,
                        String.valueOf(durationMs),
                        String.valueOf(startedAtWall),
                        String.valueOf(heardMs),
                        String.valueOf(counted),
                        String.valueOf(playing),
                        String.valueOf(positionMs),
                        String.valueOf(speed),
                        String.valueOf(seenElapsed),
                        String.valueOf(seenWall));
        return Base64.getEncoder().encodeToString(fields.getBytes(StandardCharsets.UTF_8));
    }

    /** 今の再生回のアプリのパッケージ名。まだ何も聴いていなければ null。 */
    String player() {
        return player;
    }

    /** 共有をオフにした後の再生を数えないよう、最後に観測した時点で止まったとみなす。 */
    void interrupt() {
        playing = false;
    }

    /**
     * 今の再生状態を伝える。再生していなければ playback と player は null。
     * 聴いたと数える長さに達したときだけ、送信待ちに入れる記録 1 件を返す。
     */
    String observe(Playback playback, String player, long elapsedMs, long wallMs) {
        if (title == null) {
            if (playback != null) begin(playback, player, elapsedMs, wallMs);
            return null;
        }
        if (restored) reconcileClocks(playback, elapsedMs, wallMs);
        long gap = Math.max(0, elapsedMs - seenElapsed);
        if (gap > MAX_GAP_MS) playing = false;

        if (playback == null) {
            if (playing) {
                long advance = advanceOver(gap);
                heardMs += advance;
                if (positionMs != null) positionMs += advance;
                playing = false;
                seenElapsed = elapsedMs;
                seenWall = wallMs;
            }
            return takeListen();
        }

        Long position = playback.positionAt(elapsedMs);
        boolean sameTrack =
                title.equals(playback.title)
                        && artist.equals(playback.artist)
                        && this.player.equals(player);
        if (sameTrack && !restarted(position, gap)) {
            if (playing) {
                long advance = advanceOver(gap);
                // 観測の合間の一時停止を数えないよう、位置が進んだ分までに抑える。戻るシークでは位置を使えない。
                if (position != null && positionMs != null && position >= positionMs) {
                    advance = Math.min(advance, position - positionMs);
                }
                heardMs += advance;
            }
            see(playback, position, elapsedMs, wallMs);
            return takeListen();
        }

        boolean repeated = sameTrack && playing;
        if (playing) heardMs += advanceOver(gap - timeInNewTrack(playback, position, gap));
        String finished = takeListen();
        long heardInGap = repeated ? Math.min(position, Math.round(gap * playback.speed)) : 0;
        begin(playback, player, elapsedMs, wallMs);
        if (repeated) {
            heardMs = heardInGap;
            startedAtWall = wallMs - Math.round(heardInGap / playback.speed);
        }
        return finished != null ? finished : takeListen();
    }

    /** プロセスが止まっていた間の時刻を、今の elapsedRealtime に合わせる。 */
    private void reconcileClocks(Playback playback, long elapsedMs, long wallMs) {
        restored = false;
        long wallGap = Math.max(0, wallMs - seenWall);
        if (Math.abs(wallGap - (elapsedMs - seenElapsed)) > CLOCK_SLACK_MS) {
            seenElapsed = elapsedMs - wallGap;
            playing = false;
        }
        // いつ止まったか分からないので、保存後の再生は数えない。
        if (playback == null) playing = false;
    }

    /** 同じ曲を先頭から聴き直し始めたか。途中から先頭へのシークは、同じ再生回の続きとみなす。 */
    private boolean restarted(Long position, long gap) {
        if (position == null || positionMs == null) return false;
        long edge = durationMs == null ? EDGE_MS : Math.min(EDGE_MS, durationMs / 4);
        if (playing) {
            if (durationMs == null) return false;
            double pastEnd = positionMs + gap * speed - durationMs;
            return Math.abs(pastEnd - position) <= edge;
        }
        boolean stoppedAtEnd = durationMs != null && durationMs - positionMs <= edge;
        return position <= edge && (stoppedAtEnd || gap > MAX_GAP_MS);
    }

    /** 観測の合間に次の曲が始まっていた時間。曲名より遅れて届いた前の曲の位置なら 0。 */
    private static long timeInNewTrack(Playback playback, Long position, long gap) {
        if (position == null) return 0;
        long time = Math.round(position / playback.speed);
        return time < gap ? time : 0;
    }

    private long advanceOver(long time) {
        long advance = Math.round(time * speed);
        if (positionMs == null || durationMs == null) return advance;
        return Math.min(advance, Math.max(0, durationMs - positionMs));
    }

    private void begin(Playback playback, String player, long elapsedMs, long wallMs) {
        title = playback.title;
        artist = playback.artist;
        this.player = player;
        durationMs = null;
        startedAtWall = wallMs;
        heardMs = 0;
        counted = false;
        see(playback, playback.positionAt(elapsedMs), elapsedMs, wallMs);
    }

    private void see(Playback playback, Long position, long elapsedMs, long wallMs) {
        // 長さは曲名より遅れて届いたり、一時的に欠けたりする。
        if (playback.durationMs != null) durationMs = playback.durationMs;
        playing = true;
        positionMs = position;
        speed = playback.speed;
        seenElapsed = elapsedMs;
        seenWall = wallMs;
    }

    private String takeListen() {
        long required =
                durationMs == null ? MAX_REQUIRED_MS : Math.min((durationMs + 1) / 2, MAX_REQUIRED_MS);
        if (counted || heardMs < required) return null;
        counted = true;
        return "{\"listened_at\":" + startedAtWall / 1_000
                + ",\"track_metadata\":{\"track_name\":" + Playback.quote(title)
                + ",\"artist_name\":" + Playback.quote(artist)
                + ",\"additional_info\":{\"duration_ms\":" + durationMs
                + itemEnding(player);
    }

    /** 記録の末尾。未送信の記録をアプリごとに見分けるためにも使うので、形を変えると保存済みの記録を送れなくなる。 */
    static String itemEnding(String player) {
        return ",\"media_player\":" + Playback.quote(player) + "}}}";
    }
}
