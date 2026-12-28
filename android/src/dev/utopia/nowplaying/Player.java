package dev.utopia.nowplaying;

import java.util.regex.Pattern;

/** 再生アプリ。似た名前の別のアプリを同じものとみなさないよう、パッケージ名の完全一致だけで見分ける。 */
final class Player {
    private static final Pattern PACKAGE_NAME =
            Pattern.compile("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+");

    static final Player POWERAMP = new Player("com.maxmpz.audioplayer");
    static final Player YOUTUBE_MUSIC = new Player("app.morphe.android.apps.youtube.music");

    final String packageName;

    private Player(String packageName) {
        this.packageName = packageName;
    }

    /** パッケージ名として正しくなければ null。 */
    static Player fromPackage(String packageName) {
        if (packageName == null || !PACKAGE_NAME.matcher(packageName).matches()) return null;
        return new Player(packageName);
    }

    @Override
    public boolean equals(Object other) {
        return other instanceof Player && packageName.equals(((Player) other).packageName);
    }

    @Override
    public int hashCode() {
        return packageName.hashCode();
    }

    @Override
    public String toString() {
        return packageName;
    }
}
