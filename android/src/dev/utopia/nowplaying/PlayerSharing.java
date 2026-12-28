package dev.utopia.nowplaying;

import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/**
 * 知っているアプリと、そのうち今どれを共有してよいか。オンにするたびに違う番号を割り当て、
 * オフを挟んで元に戻った場合も、挟む前に読み出したものと見分けられるようにする。
 * どのスレッドからでも呼べる。
 */
final class PlayerSharing {
    private static final String SHARED_PREFIX = "shared:";
    private static final String SEEN_PREFIX = "seen:";

    private long lastGrant;
    private volatile Map<Player, Long> grants = Collections.emptyMap();
    private volatile Set<Player> configured = Collections.emptySet();
    private volatile Set<Player> known = Collections.emptySet();

    private PlayerSharing() {}

    /** 端末に保存した設定から作る。選んだことのないアプリは、アプリを選べなかった版で共有していた 2 つだけをオンにする。 */
    static PlayerSharing restore(Map<String, ?> stored) {
        PlayerSharing sharing = new PlayerSharing();
        for (Player player : Arrays.asList(Player.POWERAMP, Player.YOUTUBE_MUSIC)) {
            sharing.set(player, !Boolean.FALSE.equals(stored.get(sharedKey(player))));
        }
        for (Map.Entry<String, ?> entry : stored.entrySet()) {
            String key = entry.getKey();
            if (key.startsWith(SHARED_PREFIX)) {
                Player player = Player.fromPackage(key.substring(SHARED_PREFIX.length()));
                if (player != null && entry.getValue() instanceof Boolean) {
                    sharing.set(player, (Boolean) entry.getValue());
                }
            } else if (key.startsWith(SEEN_PREFIX)) {
                Player player = Player.fromPackage(key.substring(SEEN_PREFIX.length()));
                if (player != null) sharing.discover(player);
            }
        }
        return sharing;
    }

    /** 共有するかどうかを Boolean で保存するキー。 */
    static String sharedKey(Player player) {
        return SHARED_PREFIX + player.packageName;
    }

    /** 見つけたことを保存するキー。共有の許可とは無関係。 */
    static String seenKey(Player player) {
        return SEEN_PREFIX + player.packageName;
    }

    /** 共有してよいアプリと、その許可の番号。後の変更は反映されない。 */
    Map<Player, Long> grants() {
        return grants;
    }

    /** 初めから共有していたか、オン・オフを選んだことのあるアプリ。未送信の履歴はこの中にしかない。後の変更は反映されない。 */
    Set<Player> configured() {
        return configured;
    }

    /** configured と、見つけただけのアプリ。後の変更は反映されない。 */
    Set<Player> known() {
        return known;
    }

    /** earlier を得てから今まで、そこに含まれるアプリがずっとオンだったか。 */
    boolean stillGrants(Map<Player, Long> earlier) {
        return grants.entrySet().containsAll(earlier.entrySet());
    }

    /** 共有の許可は変えずに、選べるアプリに加える。初めて見つけたなら true。 */
    synchronized boolean discover(Player player) {
        if (known.contains(player)) return false;
        known = with(known, player);
        return true;
    }

    synchronized void set(Player player, boolean shared) {
        discover(player);
        if (!configured.contains(player)) configured = with(configured, player);
        if (grants.containsKey(player) == shared) return;
        Map<Player, Long> next = new HashMap<>(grants);
        if (shared) next.put(player, ++lastGrant);
        else next.remove(player);
        grants = Collections.unmodifiableMap(next);
    }

    private static Set<Player> with(Set<Player> players, Player added) {
        Set<Player> next = new LinkedHashSet<>(players);
        next.add(added);
        return Collections.unmodifiableSet(next);
    }
}
