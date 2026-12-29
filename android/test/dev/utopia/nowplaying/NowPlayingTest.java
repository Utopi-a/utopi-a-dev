package dev.utopia.nowplaying;

import com.sun.net.httpserver.HttpServer;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.Executors;

public final class NowPlayingTest {
    /** 実際の Handler と同じく、予定時刻になったら最新の状態を渡して送信する。 */
    private static final class Phone {
        final PlaybackReporter reporter = new PlaybackReporter();
        final ArtworkMatcher matcher = new ArtworkMatcher();
        final List<String> sent = new ArrayList<>();
        boolean online = true;
        /** サーバーが応答で、画像がないと伝えるか。 */
        boolean artworkMissing;
        Player player = Player.POWERAMP;
        Playback playing;
        String jpeg;
        long now = 1_000_000;

        void set(Playback playback) {
            playing = playback;
            observe();
        }

        void show(String jpeg) {
            this.jpeg = jpeg;
            observe();
        }

        private void observe() {
            reporter.observe(
                    playing,
                    matcher.match(player, playing, playing == null ? null : jpeg, now),
                    now);
        }

        private long wakesAt() {
            return Math.min(reporter.nextAttemptAt(), matcher.recheckAt());
        }

        /** 送った画像だけを順に返す。画像のない送信は "-"。 */
        List<String> sentArtwork() {
            List<String> artwork = new ArrayList<>();
            for (String body : sent) {
                String[] parts = body.split("\"artworkJpeg\":\"");
                if (body.equals("stop")) artwork.add("stop");
                else artwork.add(parts.length == 1 ? "-" : parts[1].replace("\"}", ""));
            }
            return artwork;
        }

        void advance(long ms) {
            long end = now + ms;
            while (wakesAt() <= end) {
                now = Math.max(now, wakesAt());
                observe();
                if (now < reporter.nextAttemptAt()) continue;
                Playback playback = reporter.beginAttempt(now);
                sent.add(playback == null ? "stop" : playback.toJson(now, reporter.artworkToSend()));
                reporter.finishAttempt(online, online && artworkMissing);
            }
            now = end;
        }

        Playback song(String title, long position) {
            return Playback.fromPlayer(title, "歌手", 200_000, position, now, 1f);
        }
    }

    /** 実際の曲の位置と時計を進めながら、指定した間隔で観測させる。 */
    private static final class Listener {
        static final String POWERAMP = "com.maxmpz.audioplayer";
        ListenTracker tracker = ListenTracker.restore("");
        final List<String> listens = new ArrayList<>();
        String title = "曲";
        String player = POWERAMP;
        long duration = 200_000;
        long position;
        float speed = 1f;
        boolean playing = true;
        long elapsed = 1_000_000;
        long wall = 1_700_000_000_000L;

        void observe() {
            Playback playback =
                    playing ? Playback.fromPlayer(title, "歌手", duration, position, elapsed, speed) : null;
            String listen = tracker.observe(playback, playing ? player : null, elapsed, wall);
            if (listen != null) listens.add(listen);
        }

        /** 観測させずに時間だけを進める。曲の終わりに達したら先頭に戻る。 */
        void pass(long ms) {
            elapsed += ms;
            wall += ms;
            if (!playing) return;
            position += Math.round(ms * speed);
            if (duration > 0) position %= duration;
        }

        void listen(long ms, long interval) {
            observe();
            for (long left = ms; left > 0; left -= interval) {
                pass(Math.min(left, interval));
                observe();
            }
        }

        void pause(long ms) {
            playing = false;
            observe();
            pass(ms);
            playing = true;
        }

        void restart() {
            tracker = ListenTracker.restore(tracker.checkpoint());
        }
    }

    private static String listen(long startedAt, String title, Long duration, String player) {
        return "{\"listened_at\":" + startedAt + ",\"track_metadata\":{\"track_name\":\"" + title
                + "\",\"artist_name\":\"歌手\",\"additional_info\":{\"duration_ms\":" + duration
                + ",\"media_player\":\"" + player + "\"}}}";
    }

    private static String json(String title, long position) {
        return "{\"title\":\"" + title + "\",\"artist\":\"歌手\",\"durationMs\":200000,\"positionMs\":"
                + position + ",\"speed\":1.0}";
    }

    public static void main(String[] args) throws Exception {
        何も再生していなければ何も送らない();
        再生中は30秒ごとに計算した位置を送る();
        一時停止と再開を送る();
        シークと曲の切り替えを送る();
        位置だけが進む通知では送らない();
        通知が連続しても2秒に1回までに抑える();
        短い途切れでは停止を送らない();
        失敗したら間隔を空けて再送する();
        停止を送れなくてもサーバーの期限で諦める();
        トークンが拒否されたら停止も送らない();
        画像は最初だけ送り続きは維持を頼む();
        シークと一時停止の取り消しでは画像を送り直さない();
        停止の後と別の曲では画像を送り直す();
        送れたか分からない画像は送り直す();
        サーバーの期限が近ければ画像を送り直す();
        遅れて届いた画像を一度だけ送る();
        前の曲の画像を次の曲の画像として送らない();
        前の曲と同じ画像は猶予の後に送る();
        同じ曲でもアプリが違えば画像を送り直す();
        同じアプリを読み直しても画像を送り直さない();
        画像をオフにしたらすぐに消しオンに戻したら送り直す();
        画像は上限に収まるまで品質と大きさを下げる();
        最も長い曲名でも画像を含めた本文が上限に収まる();
        プレーヤーの値を契約に合わせる();
        サーバーが拒否する曲名とアーティスト名は送らない();
        範囲外の長さと位置は不明として送る();
        計算した位置は上限を超えない();
        送れない曲に切り替わったら停止を一度だけ送る();
        半分を聴いたら一度だけ記録する();
        長い曲と長さ不明の曲は4分で記録する();
        通知の頻度によらず同じ長さで記録する();
        短く飛ばした曲は記録しない();
        一時停止を数えず続きから積算する();
        見逃した一時停止は数えない();
        シークで飛ばした分は数えない();
        記録後に先頭へ戻しても二重に記録しない();
        観測が30秒ごとでも繰り返しを毎回記録する();
        末尾で止まってからの聴き直しを記録する();
        曲名より先に届いた位置で前の曲を失わない();
        観測の合間に終わった曲を終わりまでしか数えない();
        再生速度に合わせて曲の時間で数える();
        長い途切れは数えない();
        同じ曲でもアプリが違えば別の再生にする();
        プロセスの再起動をまたいで一度だけ記録する();
        端末の再起動後は止まっていた間を数えない();
        時間を空けた聴き直しは別の再生にする();
        読めない保存値は捨てる();
        記録の文字列をエスケープする();
        断られた履歴を半分ずつに分け送信できたら上限を戻す();
        履歴を送れなければ間隔を15分まで延ばす();
        履歴のトークンが拒否されたら再送を予定しない();
        履歴をオフにしたら消し終えるまでオンに戻せない();
        オフにする前に読み出した履歴はオンに戻しても送らない();
        消し残しがあれば起動後も消し終えるまでオンにできない();
        アプリはパッケージ名の完全一致で見分ける();
        初めは以前から共有していた2つだけをオンにする();
        前の版で選んだ内容を引き継ぐ();
        見つけたアプリは選ぶまで共有しない();
        見つけたアプリと選んだ内容は起動し直しても残る();
        オフを挟んだ許可は元に戻しても続きとみなさない();
        片方をオフにしてももう片方の許可は続く();
        未送信の記録をアプリごとに見分ける();
        オフにした後の再生は数えない();
        共有できる状態がそろう間だけ常駐する();
        サーバーへの要求が契約どおりになる();
        System.out.println("OK");
    }

    static void 何も再生していなければ何も送らない() {
        Phone phone = new Phone();
        phone.set(null);
        phone.advance(600_000);
        equal(Collections.emptyList(), phone.sent);
        equal(PlaybackReporter.Delivery.WAITING, phone.reporter.delivery());
    }

    static void 再生中は30秒ごとに計算した位置を送る() {
        Phone phone = new Phone();
        phone.set(phone.song("曲", 5_000));
        phone.advance(61_000);
        equal(Arrays.asList(json("曲", 6_000), json("曲", 36_000), json("曲", 66_000)), phone.sent);
        equal(PlaybackReporter.Delivery.SHARING, phone.reporter.delivery());
    }

    static void 一時停止と再開を送る() {
        Phone phone = new Phone();
        phone.set(phone.song("曲", 0));
        phone.advance(10_000);
        phone.set(null);
        phone.advance(300_000);
        phone.set(phone.song("曲", 10_000));
        phone.advance(1_000);
        equal(Arrays.asList(json("曲", 1_000), "stop", json("曲", 11_000)), phone.sent);
    }

    static void シークと曲の切り替えを送る() {
        Phone phone = new Phone();
        phone.set(phone.song("曲", 0));
        phone.advance(10_000);
        phone.set(phone.song("曲", 100_000));
        phone.advance(10_000);
        phone.set(phone.song("次の曲", 0));
        phone.advance(10_000);
        equal(Arrays.asList(json("曲", 1_000), json("曲", 101_000), json("次の曲", 1_000)), phone.sent);
    }

    static void 位置だけが進む通知では送らない() {
        Phone phone = new Phone();
        for (int second = 0; second < 29; second++) {
            phone.set(phone.song("曲", second * 1_000));
            phone.advance(1_000);
        }
        equal(1, phone.sent.size());
    }

    static void 通知が連続しても2秒に1回までに抑える() {
        Phone phone = new Phone();
        for (int i = 0; i < 100; i++) {
            phone.set(phone.song("曲" + i, 0));
            phone.advance(100);
        }
        check(phone.sent.size() <= 5, "10 秒間に " + phone.sent.size() + " 回送った");
        phone.advance(3_000);
        check(phone.sent.get(phone.sent.size() - 1).contains("曲99"), "最後の曲が送られていない");
    }

    static void 短い途切れでは停止を送らない() {
        Phone phone = new Phone();
        phone.set(phone.song("曲", 0));
        phone.advance(5_000);
        phone.set(null);
        phone.advance(500);
        phone.set(phone.song("曲", 5_000));
        phone.advance(5_000);
        equal(1, phone.sent.size());
    }

    static void 失敗したら間隔を空けて再送する() {
        Phone phone = new Phone();
        phone.online = false;
        phone.set(phone.song("曲", 0));
        phone.advance(12_000);
        equal(Arrays.asList(json("曲", 1_000), json("曲", 11_000)), phone.sent);
        equal(PlaybackReporter.Delivery.FAILING, phone.reporter.delivery());
        phone.online = true;
        phone.advance(10_000);
        equal(3, phone.sent.size());
        equal(PlaybackReporter.Delivery.SHARING, phone.reporter.delivery());
    }

    static void 停止を送れなくてもサーバーの期限で諦める() {
        Phone phone = new Phone();
        phone.set(phone.song("曲", 0));
        phone.advance(5_000);
        phone.online = false;
        phone.set(null);
        phone.advance(600_000);
        equal(8, phone.sent.size());
        equal("stop", phone.sent.get(7));
        equal(PlaybackReporter.Delivery.WAITING, phone.reporter.delivery());
    }

    static void トークンが拒否されたら停止も送らない() {
        Phone phone = new Phone();
        phone.online = false;
        phone.set(phone.song("曲", 0));
        phone.advance(1_000);
        phone.reporter.forget();
        phone.set(null);
        phone.advance(600_000);
        equal(1, phone.sent.size());
    }

    static void 画像は最初だけ送り続きは維持を頼む() {
        Phone phone = new Phone();
        phone.jpeg = "QQ==";
        phone.set(phone.song("曲", 0));
        phone.advance(61_000);
        equal(Arrays.asList("QQ==", "keep", "keep"), phone.sentArtwork());
        equal(
                "{\"title\":\"曲\",\"artist\":\"歌手\",\"durationMs\":200000,\"positionMs\":1000,"
                        + "\"speed\":1.0,\"artworkJpeg\":\"QQ==\"}",
                phone.sent.get(0));
    }

    static void シークと一時停止の取り消しでは画像を送り直さない() {
        Phone phone = new Phone();
        phone.jpeg = "a";
        phone.set(phone.song("曲", 0));
        phone.advance(10_000);
        phone.set(phone.song("曲", 100_000));
        phone.advance(5_000);
        phone.set(null);
        phone.advance(500);
        phone.set(phone.song("曲", 105_000));
        phone.advance(5_000);
        equal(Arrays.asList("a", "keep"), phone.sentArtwork());
    }

    static void 停止の後と別の曲では画像を送り直す() {
        Phone phone = new Phone();
        phone.jpeg = "a";
        phone.set(phone.song("曲", 0));
        phone.advance(5_000);
        phone.set(null);
        phone.advance(5_000);
        phone.set(phone.song("曲", 5_000));
        phone.advance(5_000);
        phone.jpeg = "b";
        phone.set(phone.song("次の曲", 0));
        phone.advance(5_000);
        equal(Arrays.asList("a", "stop", "a", "b"), phone.sentArtwork());
    }

    static void 送れたか分からない画像は送り直す() {
        Phone phone = new Phone();
        phone.online = false;
        phone.jpeg = "a";
        phone.set(phone.song("曲", 0));
        phone.advance(5_000);
        phone.online = true;
        phone.advance(37_000);
        phone.online = false;
        phone.advance(30_000);
        phone.online = true;
        phone.advance(10_000);
        equal(Arrays.asList("a", "a", "keep", "keep", "a"), phone.sentArtwork());
    }

    static void サーバーから消えた画像は次の定期送信で一度だけ送り直す() {
        Phone phone = new Phone();
        phone.jpeg = "a";
        phone.set(phone.song("曲", 0));
        phone.advance(1_000);
        phone.artworkMissing = true;
        phone.advance(30_000);
        equal(PlaybackReporter.Delivery.SHARING, phone.reporter.delivery());
        phone.artworkMissing = false;
        phone.advance(29_999);
        equal(Arrays.asList("a", "keep"), phone.sentArtwork());
        phone.advance(1);
        phone.advance(30_000);
        equal(Arrays.asList("a", "keep", "a", "keep"), phone.sentArtwork());

        phone.artworkMissing = true;
        phone.advance(30_000);
        phone.artworkMissing = false;
        phone.advance(30_000);
        equal(Arrays.asList("a", "keep", "a", "keep", "keep", "a"), phone.sentArtwork());
    }

    static void サーバーから消えた画像はシークでも送り直す() {
        Phone phone = new Phone();
        phone.artworkMissing = true;
        phone.jpeg = "a";
        phone.set(phone.song("曲", 0));
        phone.advance(10_000);
        phone.set(phone.song("曲", 100_000));
        phone.advance(1_000);
        phone.set(phone.song("曲", 50_000));
        phone.advance(5_000);
        equal(Arrays.asList("a", "a", "keep"), phone.sentArtwork());
    }

    static void サーバーが扱えない画像は曲か画像が変わるまで送り続けない() {
        Phone phone = new Phone();
        phone.artworkMissing = true;
        phone.jpeg = "a";
        phone.set(phone.song("曲", 0));
        phone.advance(121_000);
        equal(Arrays.asList("a", "a", "keep", "keep", "keep"), phone.sentArtwork());

        phone.sent.clear();
        phone.show("b");
        phone.advance(61_000);
        equal(Arrays.asList("b", "b", "keep"), phone.sentArtwork());

        phone.sent.clear();
        phone.jpeg = "c";
        phone.set(phone.song("次の曲", 0));
        phone.advance(61_000);
        equal(Arrays.asList("c", "c", "keep"), phone.sentArtwork());
    }

    static void 画像のない曲ではサーバーに画像がなくても何も足さない() {
        Phone phone = new Phone();
        phone.artworkMissing = true;
        phone.set(phone.song("曲", 0));
        phone.advance(61_000);
        equal(Arrays.asList("-", "-", "-"), phone.sentArtwork());
    }

    static void サーバーの期限が近ければ画像を送り直す() {
        for (long delay : new long[] {50_000, 60_000, 600_000}) {
            Phone phone = new Phone();
            phone.jpeg = "a";
            phone.set(phone.song("曲", 0));
            phone.advance(1_000);
            phone.now += delay;
            phone.advance(0);
            equal(Arrays.asList("a", delay == 50_000 ? "keep" : "a"), phone.sentArtwork());
        }
    }

    static void 遅れて届いた画像を一度だけ送る() {
        Phone phone = new Phone();
        phone.set(phone.song("曲", 0));
        phone.advance(8_000);
        for (int i = 0; i < 10; i++) {
            phone.show("a");
            phone.advance(1_000);
        }
        equal(Arrays.asList("-", "a"), phone.sentArtwork());
    }

    static void 前の曲の画像を次の曲の画像として送らない() {
        Phone phone = new Phone();
        phone.jpeg = "a";
        phone.set(phone.song("曲", 0));
        phone.advance(10_000);
        phone.set(phone.song("次の曲", 0));
        phone.advance(1_500);
        phone.set(phone.song("その次の曲", 0));
        phone.advance(4_000);
        phone.show("c");
        phone.advance(10_000);
        equal(Arrays.asList("a", "-", "-", "c"), phone.sentArtwork());
    }

    static void 前の曲と同じ画像は猶予の後に送る() {
        Phone phone = new Phone();
        phone.jpeg = "a";
        phone.set(phone.song("曲", 0));
        phone.advance(10_000);
        phone.set(phone.song("同じアルバムの曲", 0));
        phone.advance(5_900);
        equal(Arrays.asList("a", "-"), phone.sentArtwork());
        phone.advance(20_000);
        equal(Arrays.asList("a", "-", "a"), phone.sentArtwork());
    }

    static void 同じ曲でもアプリが違えば画像を送り直す() {
        Phone phone = new Phone();
        phone.jpeg = "a";
        phone.set(phone.song("曲", 0));
        phone.advance(5_000);
        phone.player = Player.YOUTUBE_MUSIC;
        phone.set(phone.song("曲", 5_000));
        phone.advance(10_000);
        equal(Arrays.asList("a", "-", "a"), phone.sentArtwork());
    }

    static void 画像をオフにしたらすぐに消しオンに戻したら送り直す() {
        Phone phone = new Phone();
        phone.jpeg = "a";
        phone.set(phone.song("曲", 0));
        phone.advance(10_000);
        phone.show(null);
        phone.advance(1_000);
        equal(Arrays.asList("a", "-"), phone.sentArtwork());
        equal(json("曲", 11_000), phone.sent.get(1));
        phone.show("a");
        phone.advance(2_000);
        equal(Arrays.asList("a", "-", "a"), phone.sentArtwork());
    }

    static void 画像は上限に収まるまで品質と大きさを下げる() {
        int limit = 7_680;
        List<String> tried = new ArrayList<>();
        String encoded =
                Artwork.encode(
                        (edge, quality) -> {
                            tried.add(edge + "/" + quality);
                            return new byte[edge == 144 && quality == 70 ? limit : limit + 1];
                        });
        equal(limit, Base64.getDecoder().decode(encoded).length);
        equal(
                Arrays.asList("192/85", "192/70", "192/55", "192/40", "144/85", "144/70"), tried);
        equal(null, Artwork.encode((edge, quality) -> new byte[limit + 1]));
        equal(null, Artwork.encode((edge, quality) -> null));
    }

    static void 最も長い曲名でも画像を含めた本文が上限に収まる() {
        String jpeg = Artwork.encode((edge, quality) -> new byte[Artwork.MAX_JPEG_BYTES]);
        long max = Integer.MAX_VALUE;
        for (String filler : Arrays.asList("\u0001", "\"", "あ")) {
            String longest = "a" + filler.repeat(498) + "a";
            String body = Playback.fromPlayer(longest, longest, max, max, 1, 1.23f).toJson(1, jpeg);
            int bytes = body.getBytes(StandardCharsets.UTF_8).length;
            check(bytes <= 16_384, "本文が " + bytes + " バイトになった");
        }
    }

    static void プレーヤーの値を契約に合わせる() {
        equal(null, Playback.fromPlayer(" ", "歌手", 1, 0, 1, 1f));
        equal(null, Playback.fromPlayer("曲", null, 1, 0, 1, 1f));
        equal(null, Playback.fromPlayer("曲", "歌手", 1, 0, 1, 0f));
        equal(null, Playback.fromPlayer("曲", "歌手", 1, 0, 1, Float.NaN));
        equal(
                "{\"title\":\"a\\\"b\\\\c\\u000ad\",\"artist\":\"歌手😀\",\"durationMs\":null,"
                        + "\"positionMs\":null,\"speed\":1.1}",
                Playback.fromPlayer("a\"b\\c\nd", "歌手😀", 0, -1, 1, 1.1f).toJson(9_999, null));
        Playback fast = Playback.fromPlayer("曲", "歌手", 10_000, 1_000, 100, 1.5f);
        equal(4_000L, fast.positionAt(2_100));
        equal(10_000L, fast.positionAt(999_999));
        check(Playback.fromPlayer("曲", "歌手", 1, 0, 1, 20f).toJson(1, null).contains("\"speed\":8.0"), "上限");
        check(Playback.fromPlayer("曲", "歌手", 1, 0, 1, .01f).toJson(1, null).contains("\"speed\":0.1"), "下限");
    }

    static void サーバーが拒否する曲名とアーティスト名は送らない() {
        String longest = "😀".repeat(250);
        for (String invalid : Arrays.asList("", "\u3000\u00a0\ufeff", longest + "a", "a\0b", "\0a", "a\0")) {
            equal(null, Playback.fromPlayer(invalid, "歌手", 1, 0, 1, 1f));
            equal(null, Playback.fromPlayer("曲", invalid, 1, 0, 1, 1f));
        }
        String padded = "\u3000 " + longest + "\n\u00a0";
        equal(
                "{\"title\":\"" + longest + "\",\"artist\":\"" + longest
                        + "\",\"durationMs\":1,\"positionMs\":0,\"speed\":1.0}",
                Playback.fromPlayer(padded, padded, 1, 0, 1, 1f).toJson(1, null));
    }

    static void 範囲外の長さと位置は不明として送る() {
        long max = Integer.MAX_VALUE;
        for (long invalid : new long[] {Long.MIN_VALUE, -1, max + 1, Long.MAX_VALUE}) {
            equal(
                    "{\"title\":\"曲\",\"artist\":\"歌手\",\"durationMs\":null,"
                            + "\"positionMs\":null,\"speed\":1.0}",
                    Playback.fromPlayer("曲", "歌手", invalid, invalid, 1, 1f).toJson(1, null));
        }
        equal(
                "{\"title\":\"曲\",\"artist\":\"歌手\",\"durationMs\":" + max
                        + ",\"positionMs\":" + max + ",\"speed\":1.0}",
                Playback.fromPlayer("曲", "歌手", max, max, 1, 1f).toJson(1, null));
    }

    static void 計算した位置は上限を超えない() {
        long max = Integer.MAX_VALUE;
        Playback unknownDuration = Playback.fromPlayer("曲", "歌手", 0, max - 1_000, 1, 1f);
        equal(max - 1, unknownDuration.positionAt(1_000));
        equal(max, unknownDuration.positionAt(5_000));
        equal(max, unknownDuration.positionAt(Long.MAX_VALUE));
    }

    static void 送れない曲に切り替わったら停止を一度だけ送る() {
        Phone phone = new Phone();
        phone.set(phone.song("曲", 0));
        phone.advance(10_000);
        phone.set(phone.song("a".repeat(501), 0));
        phone.advance(600_000);
        equal(Arrays.asList(json("曲", 1_000), "stop"), phone.sent);
        equal(PlaybackReporter.Delivery.WAITING, phone.reporter.delivery());
    }

    static void 半分を聴いたら一度だけ記録する() {
        Listener listener = new Listener();
        listener.listen(99_000, 1_000);
        equal(0, listener.listens.size());
        listener.listen(100_000, 1_000);
        equal(
                Arrays.asList(listen(1_700_000_000, "曲", 200_000L, Listener.POWERAMP)),
                listener.listens);
    }

    static void 長い曲と長さ不明の曲は4分で記録する() {
        for (long duration : new long[] {3_600_000, 0}) {
            Listener listener = new Listener();
            listener.duration = duration;
            listener.listen(239_000, 1_000);
            equal(0, listener.listens.size());
            listener.listen(600_000, 1_000);
            equal(
                    Arrays.asList(
                            listen(
                                    1_700_000_000,
                                    "曲",
                                    duration == 0 ? null : duration,
                                    Listener.POWERAMP)),
                    listener.listens);
        }
    }

    static void 通知の頻度によらず同じ長さで記録する() {
        for (long interval : new long[] {100, 1_000, 30_000, 45_000}) {
            Listener listener = new Listener();
            listener.listen(90_000, interval);
            equal(0, listener.listens.size());
            listener.listen(10_000, interval);
            equal(1, listener.listens.size());
        }
    }

    static void 短く飛ばした曲は記録しない() {
        Listener listener = new Listener();
        for (int i = 0; i < 50; i++) {
            listener.title = "曲" + i;
            listener.position = 0;
            listener.listen(20_000, 10_000);
        }
        equal(0, listener.listens.size());
    }

    static void 一時停止を数えず続きから積算する() {
        Listener listener = new Listener();
        listener.listen(60_000, 30_000);
        listener.pause(3_600_000);
        listener.listen(39_000, 30_000);
        equal(0, listener.listens.size());
        listener.listen(1_000, 1_000);
        equal(
                Arrays.asList(listen(1_700_000_000, "曲", 200_000L, Listener.POWERAMP)),
                listener.listens);
    }

    static void 見逃した一時停止は数えない() {
        Listener listener = new Listener();
        listener.listen(60_000, 30_000);
        listener.playing = false;
        listener.pass(50_000);
        listener.playing = true;
        listener.listen(39_000, 30_000);
        equal(0, listener.listens.size());
        listener.listen(1_000, 1_000);
        equal(1, listener.listens.size());
    }

    static void シークで飛ばした分は数えない() {
        Listener listener = new Listener();
        listener.listen(10_000, 10_000);
        listener.position = 150_000;
        listener.listen(20_000, 10_000);
        listener.position = 60_000;
        listener.listen(20_000, 10_000);
        listener.position = 120_000;
        listener.listen(49_000, 10_000);
        equal(0, listener.listens.size());
        listener.listen(1_000, 1_000);
        equal(1, listener.listens.size());
    }

    static void 記録後に先頭へ戻しても二重に記録しない() {
        Listener listener = new Listener();
        listener.listen(150_000, 30_000);
        listener.position = 0;
        listener.listen(150_000, 30_000);
        listener.pause(10_000);
        listener.position = 0;
        listener.listen(150_000, 30_000);
        equal(1, listener.listens.size());
    }

    static void 観測が30秒ごとでも繰り返しを毎回記録する() {
        for (long duration : new long[] {40_000, 200_000, 215_000}) {
            Listener listener = new Listener();
            listener.duration = duration;
            listener.listen(duration * 5, 30_000);
            List<String> expected = new ArrayList<>();
            for (int i = 0; i < 5; i++) {
                expected.add(
                        listen(
                                1_700_000_000 + i * duration / 1_000,
                                "曲",
                                duration,
                                Listener.POWERAMP));
            }
            equal(expected, listener.listens);
        }
    }

    static void 末尾で止まってからの聴き直しを記録する() {
        Listener listener = new Listener();
        listener.listen(199_000, 30_000);
        listener.pause(500);
        listener.position = 0;
        listener.listen(100_000, 30_000);
        equal(2, listener.listens.size());
    }

    static void 曲名より先に届いた位置で前の曲を失わない() {
        Listener listener = new Listener();
        listener.listen(90_000, 30_000);
        listener.pass(20_000);
        listener.title = "次の曲";
        listener.observe();
        equal(
                Arrays.asList(listen(1_700_000_000, "曲", 200_000L, Listener.POWERAMP)),
                listener.listens);
        listener.position = 0;
        listener.listen(99_000, 30_000);
        equal(1, listener.listens.size());
        listener.listen(1_000, 1_000);
        equal(2, listener.listens.size());
    }

    static void 観測の合間に終わった曲を終わりまでしか数えない() {
        Listener skipped = new Listener();
        skipped.listen(90_000, 30_000);
        skipped.pass(5_000);
        skipped.title = "次の曲";
        skipped.position = 0;
        skipped.pass(25_000);
        skipped.observe();
        equal(0, skipped.listens.size());

        Listener repeated = new Listener();
        repeated.listen(90_000, 30_000);
        repeated.position = 195_000;
        repeated.listen(30_000, 30_000);
        equal(0, repeated.listens.size());

        Listener ended = new Listener();
        ended.listen(90_000, 30_000);
        ended.position = 195_000;
        ended.observe();
        ended.pass(30_000);
        ended.playing = false;
        ended.observe();
        equal(0, ended.listens.size());
    }

    static void 再生速度に合わせて曲の時間で数える() {
        Listener listener = new Listener();
        listener.speed = 2f;
        listener.listen(49_000, 7_000);
        equal(0, listener.listens.size());
        listener.listen(1_000, 1_000);
        equal(1, listener.listens.size());
    }

    static void 長い途切れは数えない() {
        Listener listener = new Listener();
        listener.duration = 400_000;
        listener.listen(60_000, 30_000);
        listener.pass(91_000);
        listener.listen(139_000, 30_000);
        equal(0, listener.listens.size());
        listener.listen(1_000, 1_000);
        equal(1, listener.listens.size());
    }

    static void 同じ曲でもアプリが違えば別の再生にする() {
        Listener listener = new Listener();
        listener.listen(60_000, 30_000);
        listener.player = "other";
        listener.listen(60_000, 30_000);
        equal(0, listener.listens.size());
        listener.listen(40_000, 30_000);
        equal(Arrays.asList(listen(1_700_000_060, "曲", 200_000L, "other")), listener.listens);
    }

    static void プロセスの再起動をまたいで一度だけ記録する() {
        Listener listener = new Listener();
        listener.listen(80_000, 30_000);
        listener.restart();
        listener.pass(25_000);
        listener.observe();
        equal(
                Arrays.asList(listen(1_700_000_000, "曲", 200_000L, Listener.POWERAMP)),
                listener.listens);
        for (int i = 0; i < 9; i++) {
            listener.restart();
            listener.listen(10_000, 5_000);
        }
        equal(1, listener.listens.size());

        Listener silent = new Listener();
        silent.listen(80_000, 30_000);
        silent.restart();
        silent.pass(25_000);
        silent.pause(0);
        silent.listen(19_000, 1_000);
        equal(0, silent.listens.size());
        silent.listen(1_000, 1_000);
        equal(1, silent.listens.size());
    }

    static void 端末の再起動後は止まっていた間を数えない() {
        for (long elapsedAfterBoot : new long[] {30_000, 1_020_000, 5_000_000}) {
            Listener listener = new Listener();
            listener.listen(80_000, 30_000);
            listener.restart();
            listener.pass(60_000);
            listener.elapsed = elapsedAfterBoot;
            listener.listen(19_000, 1_000);
            equal(0, listener.listens.size());
            listener.listen(1_000, 1_000);
            equal(1, listener.listens.size());
            listener.restart();
            listener.elapsed = 40_000;
            listener.wall += 60_000;
            listener.position = 0;
            listener.listen(150_000, 30_000);
            equal(1, listener.listens.size());
        }
    }

    static void 時間を空けた聴き直しは別の再生にする() {
        for (boolean rebooted : new boolean[] {false, true}) {
            Listener listener = new Listener();
            listener.listen(150_000, 30_000);
            listener.pause(86_400_000);
            if (rebooted) {
                listener.restart();
                listener.elapsed = 30_000;
                listener.playing = false;
                listener.observe();
                listener.playing = true;
            }
            listener.position = 0;
            listener.listen(100_000, 30_000);
            equal(
                    Arrays.asList(
                            listen(1_700_000_000, "曲", 200_000L, Listener.POWERAMP),
                            listen(1_700_086_550, "曲", 200_000L, Listener.POWERAMP)),
                    listener.listens);
        }
    }

    static void 読めない保存値は捨てる() {
        equal("", ListenTracker.restore("").checkpoint());
        for (String broken : Arrays.asList("?", "AAAA", "MQBhAGIAYwB4AAAAAAAAAAA=")) {
            equal("", ListenTracker.restore(broken).checkpoint());
        }
        Listener listener = new Listener();
        listener.title = "a\n\"😀";
        listener.duration = 0;
        listener.listen(10_000, 10_000);
        String checkpoint = listener.tracker.checkpoint();
        equal(checkpoint, ListenTracker.restore(checkpoint).checkpoint());
    }

    static void 記録の文字列をエスケープする() {
        Listener listener = new Listener();
        listener.title = "a\"b\\c\nd";
        listener.listen(100_000, 30_000);
        equal(
                Arrays.asList(
                        listen(1_700_000_000, "a\\\"b\\\\c\\u000ad", 200_000L, Listener.POWERAMP)),
                listener.listens);
    }

    static void 断られた履歴を半分ずつに分け送信できたら上限を戻す() {
        for (int status : new int[] {400, 413}) {
            ListenUploadPolicy policy = new ListenUploadPolicy();
            equal(25, policy.batchLimit());
            for (int half : new int[] {12, 6, 3, 1}) {
                equal(
                        ListenUploadPolicy.Outcome.SPLIT,
                        policy.finish(status, policy.batchLimit(), 1_000));
                equal(half, policy.batchLimit());
                check(policy.nextAttemptAt() <= 1_000, "分けた残りをすぐに送れない");
            }
            equal(ListenUploadPolicy.Outcome.REJECTED, policy.finish(status, 1, 1_000));
            equal(1, policy.batchLimit());
            equal(61_000L, policy.nextAttemptAt());
            equal(ListenUploadPolicy.Outcome.SENT, policy.finish(200, 1, 61_000));
            equal(25, policy.batchLimit());
            check(policy.nextAttemptAt() <= 61_000, "残りの履歴をすぐに送れない");
        }
        ListenUploadPolicy partial = new ListenUploadPolicy();
        partial.finish(400, 5, 1_000);
        equal(2, partial.batchLimit());
    }

    static void 履歴を送れなければ間隔を15分まで延ばす() {
        for (int status : new int[] {MusicApi.UNREACHABLE, 302, 429, 500}) {
            ListenUploadPolicy policy = new ListenUploadPolicy();
            long now = 1_000;
            for (int minutes : new int[] {1, 2, 4, 8, 15, 15}) {
                equal(ListenUploadPolicy.Outcome.RETRY, policy.finish(status, 25, now));
                equal(now + minutes * 60_000L, policy.nextAttemptAt());
                now = policy.nextAttemptAt();
            }
            for (int i = 0; i < 100; i++) {
                policy.finish(status, 25, now);
                equal(now + 900_000, policy.nextAttemptAt());
            }
            equal(25, policy.batchLimit());
            policy.finish(200, 25, now);
            policy.finish(status, 25, now);
            equal(now + 60_000, policy.nextAttemptAt());
        }
    }

    static void 履歴のトークンが拒否されたら再送を予定しない() {
        ListenUploadPolicy policy = new ListenUploadPolicy();
        equal(ListenUploadPolicy.Outcome.UNAUTHORIZED, policy.finish(401, 25, 1_000));
        equal(25, policy.batchLimit());
        check(policy.nextAttemptAt() <= 1_000, "トークンを直してもすぐに送れない");
        policy.finish(500, 25, 1_000);
        equal(61_000L, policy.nextAttemptAt());
    }

    static void 履歴をオフにしたら消し終えるまでオンに戻せない() {
        ListenConsent consent = new ListenConsent(true, true);
        check(consent.allows(consent.generation()), "オンのまま起動したのに送れない");
        check(consent.disable(), "オフにできない");
        check(!consent.allows(consent.generation()), "オフにした直後に送れてしまう");
        check(!consent.enable(), "消し終える前にオンへ戻せてしまう");
        check(!consent.disable(), "オフの操作が重複して受け付けられる");
        equal(ListenConsent.State.CLEARING, consent.state());
        consent.finishClearing();
        check(consent.enable(), "消し終えてもオンに戻せない");
        check(consent.allows(consent.generation()), "オンに戻しても送れない");
        consent.finishClearing();
        equal(ListenConsent.State.ON, consent.state());
    }

    static void オフにする前に読み出した履歴はオンに戻しても送らない() {
        ListenConsent consent = new ListenConsent(true, true);
        long beforeDisable = consent.generation();
        consent.disable();
        long whileClearing = consent.generation();
        consent.finishClearing();
        consent.enable();
        check(!consent.allows(beforeDisable), "オフにする前の履歴を送れてしまう");
        check(!consent.allows(whileClearing), "消している間に読み出した履歴を送れてしまう");
    }

    static void 消し残しがあれば起動後も消し終えるまでオンにできない() {
        ListenConsent leftover = new ListenConsent(false, true);
        check(!leftover.enable(), "消し残しがあるのにオンにできてしまう");
        leftover.finishClearing();
        check(leftover.enable(), "消し終えてもオンにできない");
        check(new ListenConsent(false, false).enable(), "初回にオンにできない");
    }

    private static Player player(String packageName) {
        return Player.fromPackage(packageName);
    }

    private static Set<Player> players(Player... players) {
        return new HashSet<>(Arrays.asList(players));
    }

    static void アプリはパッケージ名の完全一致で見分ける() {
        equal(Player.POWERAMP, player("com.maxmpz.audioplayer"));
        equal(Player.YOUTUBE_MUSIC, player("app.morphe.android.apps.youtube.music"));
        for (String other :
                Arrays.asList(
                        "app.morphe.android.youtube",
                        "com.google.android.youtube",
                        "com.google.android.apps.youtube.music",
                        "app.morphe.android.apps.youtube.music.debug",
                        "APP.MORPHE.ANDROID.APPS.YOUTUBE.MUSIC")) {
            equal(other, player(other).packageName);
            check(!Player.POWERAMP.equals(player(other)), other);
            check(!Player.YOUTUBE_MUSIC.equals(player(other)), other);
        }
        for (String invalid :
                Arrays.asList("", " ", "player", ".com.example", "com.example.", "com..example",
                        "com.1example", "com.example\n", " com.example", "com.例", "com.exa\"mple")) {
            equal(null, player(invalid));
        }
        equal(null, player(null));
    }

    static void 初めは以前から共有していた2つだけをオンにする() {
        PlayerSharing sharing = PlayerSharing.restore(Collections.emptyMap());
        equal(players(Player.POWERAMP, Player.YOUTUBE_MUSIC), sharing.grants().keySet());
        equal(players(Player.POWERAMP, Player.YOUTUBE_MUSIC), sharing.known());
    }

    static void 前の版で選んだ内容を引き継ぐ() {
        for (boolean poweramp : new boolean[] {false, true}) {
            for (boolean music : new boolean[] {false, true}) {
                // 1.3 が保存した形。
                Map<String, Object> stored = new HashMap<>();
                stored.put("token", "t");
                stored.put("history", true);
                stored.put("shared:com.maxmpz.audioplayer", poweramp);
                stored.put("shared:app.morphe.android.apps.youtube.music", music);
                PlayerSharing sharing = PlayerSharing.restore(stored);
                equal(poweramp, sharing.grants().containsKey(Player.POWERAMP));
                equal(music, sharing.grants().containsKey(Player.YOUTUBE_MUSIC));
                equal(players(Player.POWERAMP, Player.YOUTUBE_MUSIC), sharing.known());
                equal(players(Player.POWERAMP, Player.YOUTUBE_MUSIC), sharing.configured());
            }
        }
    }

    static void 見つけたアプリは選ぶまで共有しない() {
        for (String name :
                Arrays.asList(
                        "com.google.android.youtube",
                        "app.morphe.android.youtube",
                        "com.google.android.apps.youtube.music",
                        "com.spotify.music")) {
            PlayerSharing sharing = PlayerSharing.restore(Collections.emptyMap());
            Map<Player, Long> before = sharing.grants();
            check(sharing.discover(player(name)), "新しいアプリと伝わらない");
            check(!sharing.discover(player(name)), "見つけるたびに新しいアプリと伝わる");
            check(sharing.known().contains(player(name)), "選べるアプリに出ない");
            equal(before, sharing.grants());
            check(!sharing.configured().contains(player(name)), "見つけただけで件数を数える対象になる");

            sharing.set(player(name), true);
            check(sharing.grants().containsKey(player(name)), "選んでも共有しない");
            check(sharing.stillGrants(before), "無関係なアプリの操作で送信が止まる");
            Map<Player, Long> selected = sharing.grants();
            sharing.set(player(name), false);
            equal(before, sharing.grants());
            check(sharing.configured().contains(player(name)), "オフにすると残った履歴を数えない");
            sharing.set(player(name), true);
            check(!sharing.stillGrants(selected), "オフを挟んだ履歴を選び直さずに送れてしまう");
        }
        PlayerSharing defaults = PlayerSharing.restore(Collections.emptyMap());
        check(!defaults.discover(Player.POWERAMP), "以前から選べるアプリが新しいアプリと伝わる");
    }

    static void 見つけたアプリと選んだ内容は起動し直しても残る() {
        Player youtube = player("com.google.android.youtube");
        Player spotify = player("com.spotify.music");
        Player added = player("com.example.added");
        equal("seen:com.google.android.youtube", PlayerSharing.seenKey(youtube));
        equal("shared:com.spotify.music", PlayerSharing.sharedKey(spotify));
        Map<String, Object> stored = new HashMap<>();
        stored.put("seen:com.google.android.youtube", true);
        stored.put("seen:com.spotify.music", true);
        stored.put("shared:com.spotify.music", true);
        stored.put("shared:com.example.added", false);
        stored.put("shared:", true);
        stored.put("seen:invalid", true);
        PlayerSharing sharing = PlayerSharing.restore(stored);
        equal(players(Player.POWERAMP, Player.YOUTUBE_MUSIC, youtube, spotify, added), sharing.known());
        equal(players(Player.POWERAMP, Player.YOUTUBE_MUSIC, spotify, added), sharing.configured());
        equal(players(Player.POWERAMP, Player.YOUTUBE_MUSIC, spotify), sharing.grants().keySet());
        check(!sharing.discover(youtube), "起動し直すたびに新しいアプリと伝わる");
    }

    static void 同じアプリを読み直しても画像を送り直さない() {
        Playback playback = Playback.fromPlayer("曲", "歌手", 200_000, 0, 1, 1f);
        ArtworkMatcher matcher = new ArtworkMatcher();
        Artwork first = matcher.match(player("com.spotify.music"), playback, "A", 0);
        Artwork again = matcher.match(player("com.spotify.music"), playback, "A", 1_000);
        check(again != null && again.isSameAs(first), "同じアプリの同じ画像を別のものとみなす");
        equal(null, matcher.match(Player.POWERAMP, playback, "A", 2_000));
    }

    static void オフを挟んだ許可は元に戻しても続きとみなさない() {
        PlayerSharing sharing = PlayerSharing.restore(Collections.emptyMap());
        Map<Player, Long> before = sharing.grants();
        sharing.set(Player.YOUTUBE_MUSIC, true);
        check(sharing.stillGrants(before), "変わっていないのに許可が切れた");
        sharing.set(Player.YOUTUBE_MUSIC, false);
        equal(Collections.singleton(Player.POWERAMP), sharing.grants().keySet());
        check(!sharing.stillGrants(before), "オフにする前に読み出した履歴を送れてしまう");
        sharing.set(Player.YOUTUBE_MUSIC, true);
        check(!sharing.stillGrants(before), "オフを挟んだ履歴を選び直さずに送れてしまう");
        check(sharing.stillGrants(sharing.grants()), "オンに戻しても送れない");
    }

    static void 片方をオフにしてももう片方の許可は続く() {
        PlayerSharing sharing =
                PlayerSharing.restore(
                        Collections.singletonMap(
                                "shared:app.morphe.android.apps.youtube.music", false));
        Map<Player, Long> powerampOnly = sharing.grants();
        sharing.set(Player.YOUTUBE_MUSIC, true);
        sharing.set(Player.YOUTUBE_MUSIC, false);
        check(sharing.stillGrants(powerampOnly), "無関係なアプリの操作で送信が止まる");
        sharing.set(Player.POWERAMP, false);
        equal(Collections.emptySet(), sharing.grants().keySet());
    }

    static void 未送信の記録をアプリごとに見分ける() {
        String poweramp = ListenTracker.itemEnding(Player.POWERAMP.packageName);
        String music = ListenTracker.itemEnding(Player.YOUTUBE_MUSIC.packageName);
        // 1.1 が保存した形。
        check(listen(1, "曲", 200_000L, "com.maxmpz.audioplayer").endsWith(poweramp), "Poweramp");
        check(
                listen(1, "曲", null, "app.morphe.android.apps.youtube.music").endsWith(music),
                "YouTube Music");

        Listener listener = new Listener();
        listener.title = "曲" + poweramp;
        listener.player = Player.YOUTUBE_MUSIC.packageName;
        listener.listen(100_000, 30_000);
        check(listener.listens.get(0).endsWith(music), "聴いたアプリの記録と見分けられない");
        check(!listener.listens.get(0).endsWith(poweramp), "曲名で別のアプリの記録に見えてしまう");
    }

    static void オフにした後の再生は数えない() {
        for (boolean restarted : new boolean[] {false, true}) {
            Listener switched = new Listener();
            switched.listen(90_000, 30_000);
            if (restarted) switched.restart();
            switched.pass(20_000);
            switched.tracker.interrupt();
            switched.title = "別のアプリの曲";
            switched.player = "other";
            switched.position = 0;
            switched.observe();
            equal(0, switched.listens.size());

            Listener resumed = new Listener();
            resumed.listen(90_000, 30_000);
            if (restarted) resumed.restart();
            resumed.pass(20_000);
            resumed.tracker.interrupt();
            resumed.listen(9_000, 1_000);
            equal(0, resumed.listens.size());
            resumed.listen(1_000, 1_000);
            equal(1, resumed.listens.size());
        }

        Listener counted = new Listener();
        counted.duration = 1_200_000;
        counted.listen(300_000, 30_000);
        counted.tracker.interrupt();
        counted.listen(500_000, 30_000);
        equal(1, counted.listens.size());
    }

    static void 共有できる状態がそろう間だけ常駐する() {
        boolean[] values = {false, true};
        for (boolean connected : values) {
            for (boolean sharingEnabled : values) {
                for (boolean hasSharedPlayers : values) {
                    for (boolean hasAccess : values) {
                        List<Boolean> state =
                                Arrays.asList(connected, sharingEnabled, hasSharedPlayers, hasAccess);
                        check(
                                KeepAlivePolicy.shouldStayForeground(
                                                connected, sharingEnabled, hasSharedPlayers, hasAccess)
                                        == !state.contains(false),
                                "接続・共有・対象アプリ・アクセス: " + state);
                    }
                }
            }
        }
    }

    static void サーバーへの要求が契約どおりになる() throws Exception {
        List<String> requests = Collections.synchronizedList(new ArrayList<>());
        HttpServer server =
                HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.setExecutor(
                Executors.newCachedThreadPool(
                        task -> {
                            Thread thread = new Thread(task);
                            thread.setDaemon(true);
                            return thread;
                        }));
        server.createContext(
                "/",
                exchange -> {
                    String path = exchange.getRequestURI().getPath();
                    String body =
                            new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
                    requests.add(
                            exchange.getRequestMethod()
                                    + " " + path
                                    + " " + exchange.getRequestHeaders().getFirst("Authorization")
                                    + " " + exchange.getRequestHeaders().getFirst("User-Agent")
                                    + " " + body);
                    if (path.startsWith("/slow/")) {
                        try {
                            Thread.sleep(2_000);
                        } catch (InterruptedException e) {
                            Thread.currentThread().interrupt();
                        }
                    }
                    int status = 200;
                    if (path.startsWith("/moved/")) {
                        exchange.getResponseHeaders().set("Location", "/api/validate-token");
                        status = 302;
                    } else if (path.startsWith("/denied/")) {
                        status = 401;
                    } else if (path.startsWith("/invalid/")) {
                        status = 400;
                    }
                    if (path.startsWith("/missing/") || path.startsWith("/denied/")) {
                        exchange.getResponseHeaders().set("X-Music-Artwork", "missing");
                    }
                    exchange.sendResponseHeaders(status, -1);
                    exchange.close();
                });
        server.start();
        String origin = "http://127.0.0.1:" + server.getAddress().getPort();
        String listens =
                "{\"listen_type\":\"import\",\"payload\":["
                        + listen(1_700_000_000, "曲", 200_000L, Listener.POWERAMP) + "]}";
        try {
            MusicApi api = new MusicApi(origin + "/api/", 2_000);
            equal(200, api.validateToken("t"));
            MusicApi.Response normal = api.sendPlayback("t", "{\"title\":\"曲\"}");
            equal(200, normal.status);
            equal(false, normal.artworkMissing);
            MusicApi.Response missing =
                    new MusicApi(origin + "/missing/", 2_000).sendPlayback("t", "{}");
            equal(200, missing.status);
            equal(true, missing.artworkMissing);
            MusicApi.Response denied =
                    new MusicApi(origin + "/denied/", 2_000).sendPlayback("t", "{}");
            equal(401, denied.status);
            equal(false, denied.artworkMissing);
            equal(200, api.sendStop("t").status);
            equal(200, api.sendListens("t", listens));
            equal(401, new MusicApi(origin + "/denied/", 2_000).sendListens("t", listens));
            equal(400, new MusicApi(origin + "/invalid/", 2_000).sendListens("t", listens));
            equal(401, new MusicApi(origin + "/denied/", 2_000).validateToken("t"));
            equal(302, new MusicApi(origin + "/moved/", 2_000).validateToken("t"));
            equal(302, new MusicApi(origin + "/moved/", 2_000).sendStop("t").status);
            equal(MusicApi.UNREACHABLE, new MusicApi(origin + "/slow/", 200).validateToken("t"));
        } finally {
            server.stop(0);
        }
        equal(MusicApi.UNREACHABLE, new MusicApi(origin + "/api/", 200).sendStop("t").status);
        String auth = " token t utopi-a-now-playing ";
        equal(
                Arrays.asList(
                        "GET /api/validate-token" + auth,
                        "POST /api/playback" + auth + "{\"title\":\"曲\"}",
                        "POST /missing/playback" + auth + "{}",
                        "POST /denied/playback" + auth + "{}",
                        "POST /api/stop" + auth,
                        "POST /api/submit-listens" + auth + listens,
                        "POST /denied/submit-listens" + auth + listens,
                        "POST /invalid/submit-listens" + auth + listens,
                        "GET /denied/validate-token" + auth,
                        "GET /moved/validate-token" + auth,
                        "POST /moved/stop" + auth,
                        "GET /slow/validate-token" + auth),
                requests);
    }

    private static void equal(Object expected, Object actual) {
        check(Objects.equals(expected, actual), "期待: " + expected + "\n実際: " + actual);
    }

    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
