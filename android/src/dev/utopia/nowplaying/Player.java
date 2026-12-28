package dev.utopia.nowplaying;

/** 共有できるアプリのすべて。通常の YouTube（Morphe 版を含む）を拾わないよう、パッケージ名の完全一致だけで見分ける。 */
enum Player {
    POWERAMP("com.maxmpz.audioplayer"),
    YOUTUBE_MUSIC("app.morphe.android.apps.youtube.music");

    final String packageName;

    Player(String packageName) {
        this.packageName = packageName;
    }

    /** 共有できないアプリなら null。 */
    static Player fromPackage(String packageName) {
        for (Player player : values()) {
            if (player.packageName.equals(packageName)) return player;
        }
        return null;
    }
}
