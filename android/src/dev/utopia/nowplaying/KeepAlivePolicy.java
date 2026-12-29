package dev.utopia.nowplaying;

/** 再生を見張れる間だけ、サービスをフォアグラウンドに保つ。次の再生に気づけるよう、再生していない間も保つ。 */
final class KeepAlivePolicy {
    private KeepAlivePolicy() {}

    static boolean shouldStayForeground(
            boolean connected, boolean sharingEnabled, boolean hasSharedPlayers, boolean hasAccess) {
        return connected && sharingEnabled && hasSharedPlayers && hasAccess;
    }
}
