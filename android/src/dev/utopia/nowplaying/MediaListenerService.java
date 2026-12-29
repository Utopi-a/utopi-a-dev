package dev.utopia.nowplaying;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.service.notification.NotificationListenerService;
import android.util.Log;
import java.util.function.Consumer;

/**
 * MediaSessionManager を使う資格を得て、共有中にプロセスを終了されにくくするためのサービス。
 * 通知を読まないよう、onNotificationPosted などは実装しない。
 */
public final class MediaListenerService extends NotificationListenerService {
    private static final String CHANNEL_ID = "keep_alive";
    private static final int NOTIFICATION_ID = 1;

    /** 登録と解除で同じ参照を渡せるよう、1 つだけ作る。 */
    private final Consumer<Boolean> foregroundSync = this::syncForeground;
    /** main スレッドでだけ読み書きする。 */
    private boolean foreground;

    @Override
    public void onListenerConnected() {
        PlaybackMonitor.get(this).attachService(foregroundSync);
    }

    @Override
    public void onListenerDisconnected() {
        disconnect();
        PlaybackMonitor.get(this).reconnect();
    }

    @Override
    public void onDestroy() {
        disconnect();
        super.onDestroy();
    }

    private void disconnect() {
        PlaybackMonitor.get(this).detachService(foregroundSync);
        syncForeground(false);
    }

    private void syncForeground(boolean active) {
        if (!active) {
            if (!foreground) return;
            stopForeground(STOP_FOREGROUND_REMOVE);
            foreground = false;
            return;
        }
        // Android 15 は例外を出さずに開始を無視することがあるため、有効化は foreground の値で省かず毎回試す。
        try {
            Notification notification = keepAliveNotification();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            foreground = true;
        } catch (IllegalStateException | SecurityException e) {
            // Android 12 以降はバックグラウンドからの開始を断ることがある。監視は続け、次の同期で試し直す。
            Log.w("MediaListenerService", "フォアグラウンドにできませんでした", e);
        }
    }

    private Notification keepAliveNotification() {
        NotificationChannel channel =
                new NotificationChannel(
                        CHANNEL_ID,
                        getString(R.string.keep_alive_channel),
                        NotificationManager.IMPORTANCE_MIN);
        channel.setShowBadge(false);
        channel.setSound(null, null);
        channel.enableVibration(false);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        return new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_note)
                .setContentTitle(getString(R.string.app_name))
                .setContentText(getString(R.string.keep_alive_text))
                .setOngoing(true)
                .setCategory(Notification.CATEGORY_SERVICE)
                .setVisibility(Notification.VISIBILITY_SECRET)
                .setContentIntent(
                        PendingIntent.getActivity(
                                this,
                                0,
                                new Intent(this, MainActivity.class)
                                        .addFlags(
                                                Intent.FLAG_ACTIVITY_SINGLE_TOP
                                                        | Intent.FLAG_ACTIVITY_CLEAR_TOP),
                                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
                .build();
    }
}
