package dev.utopia.nowplaying;

import java.util.Collections;
import java.util.EnumMap;
import java.util.Map;
import java.util.Set;

/**
 * 今どのアプリを共有してよいか。オンにするたびに違う番号を割り当て、
 * オフを挟んで元に戻った場合も、挟む前に読み出したものと見分けられるようにする。
 * どのスレッドからでも呼べる。
 */
final class PlayerSharing {
    private long lastGrant;
    private volatile Map<Player, Long> grants;

    PlayerSharing(Set<Player> shared) {
        Map<Player, Long> initial = new EnumMap<>(Player.class);
        for (Player player : shared) initial.put(player, lastGrant);
        grants = Collections.unmodifiableMap(initial);
    }

    /** 共有してよいアプリと、その許可の番号。後の変更は反映されない。 */
    Map<Player, Long> grants() {
        return grants;
    }

    /** earlier を得てから今まで、そこに含まれるアプリがずっとオンだったか。 */
    boolean stillGrants(Map<Player, Long> earlier) {
        return grants.entrySet().containsAll(earlier.entrySet());
    }

    synchronized void set(Player player, boolean shared) {
        if (grants.containsKey(player) == shared) return;
        Map<Player, Long> next = new EnumMap<>(Player.class);
        next.putAll(grants);
        if (shared) next.put(player, ++lastGrant);
        else next.remove(player);
        grants = Collections.unmodifiableMap(next);
    }
}
