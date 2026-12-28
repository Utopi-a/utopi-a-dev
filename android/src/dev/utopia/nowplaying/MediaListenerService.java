package dev.utopia.nowplaying;

import android.service.notification.NotificationListenerService;

/**
 * MediaSessionManager を使う資格を得るためだけのサービス。
 * 通知を読まないよう、onNotificationPosted などは実装しない。
 */
public final class MediaListenerService extends NotificationListenerService {
    @Override
    public void onListenerConnected() {
        PlaybackMonitor.get(this).setConnected(true);
    }

    @Override
    public void onListenerDisconnected() {
        PlaybackMonitor monitor = PlaybackMonitor.get(this);
        monitor.setConnected(false);
        monitor.reconnect();
    }

    @Override
    public void onDestroy() {
        PlaybackMonitor.get(this).setConnected(false);
        super.onDestroy();
    }
}
