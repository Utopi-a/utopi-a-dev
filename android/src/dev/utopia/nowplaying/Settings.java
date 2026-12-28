package dev.utopia.nowplaying;

import android.content.Context;
import android.content.SharedPreferences;

/** トークンは停止後も残す。最後の停止通知と、貼り直さずに再開するために使う。 */
final class Settings {
    enum Mode { OFF, ON, REJECTED }

    private static final String TOKEN = "token";
    private static final String MODE = "mode";
    private static final String HISTORY = "history";
    private static final String ARTWORK = "artwork";

    private final SharedPreferences preferences;

    Settings(Context context) {
        preferences = context.getSharedPreferences("settings", Context.MODE_PRIVATE);
    }

    String token() {
        return preferences.getString(TOKEN, "");
    }

    Mode mode() {
        return Mode.valueOf(preferences.getString(MODE, Mode.OFF.name()));
    }

    boolean historyEnabled() {
        return preferences.getBoolean(HISTORY, false);
    }

    void enableHistory() {
        preferences.edit().putBoolean(HISTORY, true).apply();
    }

    /** 直後にプロセスが終わってもオンに戻らないよう、書き終えるまで待つ。書けなければ false。 */
    boolean disableHistory() {
        return preferences.edit().putBoolean(HISTORY, false).commit();
    }

    boolean artworkEnabled() {
        return preferences.getBoolean(ARTWORK, false);
    }

    void enableArtwork() {
        preferences.edit().putBoolean(ARTWORK, true).apply();
    }

    /** disableHistory と同じ理由で、書き終えるまで待つ。書けなければ false。 */
    boolean disableArtwork() {
        return preferences.edit().putBoolean(ARTWORK, false).commit();
    }

    PlayerSharing playerSharing() {
        return PlayerSharing.restore(preferences.getAll());
    }

    void rememberPlayer(Player player) {
        preferences.edit().putBoolean(PlayerSharing.seenKey(player), true).apply();
    }

    void sharePlayer(Player player) {
        preferences.edit().putBoolean(PlayerSharing.sharedKey(player), true).apply();
    }

    /** disableHistory と同じ理由で、書き終えるまで待つ。書けなければ false。 */
    boolean unsharePlayer(Player player) {
        return preferences.edit().putBoolean(PlayerSharing.sharedKey(player), false).commit();
    }

    void turnOn(String token) {
        preferences.edit().putString(TOKEN, token).putString(MODE, Mode.ON.name()).apply();
    }

    void turnOff() {
        preferences.edit().putString(MODE, Mode.OFF.name()).apply();
    }

    void reject() {
        preferences.edit().remove(TOKEN).putString(MODE, Mode.REJECTED.name()).apply();
    }
}
