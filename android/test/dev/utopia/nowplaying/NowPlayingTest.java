package dev.utopia.nowplaying;

import com.sun.net.httpserver.HttpServer;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.Executors;

public final class NowPlayingTest {
    /** 実際の Handler と同じく、予定時刻になったら最新の状態を渡して送信する。 */
    private static final class Phone {
        final PlaybackReporter reporter = new PlaybackReporter();
        final List<String> sent = new ArrayList<>();
        boolean online = true;
        Playback playing;
        long now = 1_000_000;

        void set(Playback playback) {
            playing = playback;
            reporter.observe(playing, now);
        }

        void advance(long ms) {
            long end = now + ms;
            while (reporter.nextAttemptAt() <= end) {
                now = Math.max(now, reporter.nextAttemptAt());
                reporter.observe(playing, now);
                if (now < reporter.nextAttemptAt()) continue;
                Playback playback = reporter.beginAttempt(now);
                sent.add(playback == null ? "stop" : playback.toJson(now));
                reporter.finishAttempt(online);
            }
            now = end;
        }

        Playback song(String title, long position) {
            return Playback.fromPlayer(title, "歌手", 200_000, position, now, 1f);
        }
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
        プレーヤーの値を契約に合わせる();
        サーバーが拒否する曲名とアーティスト名は送らない();
        範囲外の長さと位置は不明として送る();
        計算した位置は上限を超えない();
        送れない曲に切り替わったら停止を一度だけ送る();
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

    static void プレーヤーの値を契約に合わせる() {
        equal(null, Playback.fromPlayer(" ", "歌手", 1, 0, 1, 1f));
        equal(null, Playback.fromPlayer("曲", null, 1, 0, 1, 1f));
        equal(null, Playback.fromPlayer("曲", "歌手", 1, 0, 1, 0f));
        equal(null, Playback.fromPlayer("曲", "歌手", 1, 0, 1, Float.NaN));
        equal(
                "{\"title\":\"a\\\"b\\\\c\\u000ad\",\"artist\":\"歌手😀\",\"durationMs\":null,"
                        + "\"positionMs\":null,\"speed\":1.1}",
                Playback.fromPlayer("a\"b\\c\nd", "歌手😀", 0, -1, 1, 1.1f).toJson(9_999));
        Playback fast = Playback.fromPlayer("曲", "歌手", 10_000, 1_000, 100, 1.5f);
        equal(4_000L, fast.positionAt(2_100));
        equal(10_000L, fast.positionAt(999_999));
        check(Playback.fromPlayer("曲", "歌手", 1, 0, 1, 20f).toJson(1).contains("\"speed\":8.0"), "上限");
        check(Playback.fromPlayer("曲", "歌手", 1, 0, 1, .01f).toJson(1).contains("\"speed\":0.1"), "下限");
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
                Playback.fromPlayer(padded, padded, 1, 0, 1, 1f).toJson(1));
    }

    static void 範囲外の長さと位置は不明として送る() {
        long max = Integer.MAX_VALUE;
        for (long invalid : new long[] {Long.MIN_VALUE, -1, max + 1, Long.MAX_VALUE}) {
            equal(
                    "{\"title\":\"曲\",\"artist\":\"歌手\",\"durationMs\":null,"
                            + "\"positionMs\":null,\"speed\":1.0}",
                    Playback.fromPlayer("曲", "歌手", invalid, invalid, 1, 1f).toJson(1));
        }
        equal(
                "{\"title\":\"曲\",\"artist\":\"歌手\",\"durationMs\":" + max
                        + ",\"positionMs\":" + max + ",\"speed\":1.0}",
                Playback.fromPlayer("曲", "歌手", max, max, 1, 1f).toJson(1));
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
                    }
                    exchange.sendResponseHeaders(status, -1);
                    exchange.close();
                });
        server.start();
        String origin = "http://127.0.0.1:" + server.getAddress().getPort();
        try {
            MusicApi api = new MusicApi(origin + "/api/", 2_000);
            equal(200, api.validateToken("t"));
            equal(200, api.sendPlayback("t", "{\"title\":\"曲\"}"));
            equal(200, api.sendStop("t"));
            equal(401, new MusicApi(origin + "/denied/", 2_000).validateToken("t"));
            equal(302, new MusicApi(origin + "/moved/", 2_000).validateToken("t"));
            equal(302, new MusicApi(origin + "/moved/", 2_000).sendStop("t"));
            equal(MusicApi.UNREACHABLE, new MusicApi(origin + "/slow/", 200).validateToken("t"));
        } finally {
            server.stop(0);
        }
        equal(MusicApi.UNREACHABLE, new MusicApi(origin + "/api/", 200).sendStop("t"));
        String auth = " token t utopi-a-now-playing ";
        equal(
                Arrays.asList(
                        "GET /api/validate-token" + auth,
                        "POST /api/playback" + auth + "{\"title\":\"曲\"}",
                        "POST /api/stop" + auth,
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
