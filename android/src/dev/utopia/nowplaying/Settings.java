package dev.utopia.nowplaying;

import android.content.Context;
import android.content.SharedPreferences;

/** トークンは停止後も残す。最後の停止通知と、貼り直さずに再開するために使う。 */
final class Settings {
    enum Mode { OFF, ON, REJECTED }

    private static final String TOKEN = "token";
    private static final String MODE = "mode";
    private static final String HISTORY = "history";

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

    void setHistoryEnabled(boolean enabled) {
        preferences.edit().putBoolean(HISTORY, enabled).apply();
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
