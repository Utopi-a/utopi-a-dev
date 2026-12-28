package dev.utopia.nowplaying;

import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** ステータスは HTTP のもの。応答を受け取れなければ UNREACHABLE。 */
final class MusicApi {
    static final class Response {
        final int status;
        /** 再生状態は保存できたが、送るか維持を頼んだ画像がサーバーにない。 */
        final boolean artworkMissing;

        Response(int status, boolean artworkMissing) {
            this.status = status;
            this.artworkMissing = artworkMissing;
        }
    }

    static final int UNREACHABLE = -1;
    static final int OK = 200;
    static final int UNAUTHORIZED = 401;

    private static final String PRODUCTION = "https://www.utopi-a.dev/api/music/1/";

    private final String baseUrl;
    private final int timeoutMs;

    MusicApi() {
        this(PRODUCTION, 10_000);
    }

    /** テスト用。 */
    MusicApi(String baseUrl, int timeoutMs) {
        this.baseUrl = baseUrl;
        this.timeoutMs = timeoutMs;
    }

    int validateToken(String token) {
        return request("GET", "validate-token", token, null).status;
    }

    Response sendPlayback(String token, String json) {
        return request("POST", "playback", token, json);
    }

    Response sendStop(String token) {
        return request("POST", "stop", token, "");
    }

    int sendListens(String token, String json) {
        return request("POST", "submit-listens", token, json).status;
    }

    private Response request(String method, String path, String token, String body) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(baseUrl + path).openConnection();
            connection.setRequestMethod(method);
            connection.setConnectTimeout(timeoutMs);
            connection.setReadTimeout(timeoutMs);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestProperty("Authorization", "token " + token);
            // 既定の User-Agent には端末の機種名と OS のビルド番号が入る。
            connection.setRequestProperty("User-Agent", "utopi-a-now-playing");
            if (body != null) {
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                if (bytes.length > 0) connection.setRequestProperty("Content-Type", "application/json");
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(bytes);
                }
            }
            int status = connection.getResponseCode();
            return new Response(
                    status,
                    status == OK
                            && "missing".equals(connection.getHeaderField("X-Music-Artwork")));
        } catch (IOException e) {
            return new Response(UNREACHABLE, false);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
