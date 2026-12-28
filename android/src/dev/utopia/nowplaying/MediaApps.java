package dev.utopia.nowplaying;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.drawable.Drawable;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.net.Uri;
import android.service.media.MediaBrowserService;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.SortedMap;
import java.util.TreeMap;

/** 共有するアプリを選ぶ画面のために、端末にある再生アプリとその名前・アイコンを調べる。結果は画面に出すだけで、送信も保存もしない。 */
final class MediaApps {
    /** 端末での名前が公式の YouTube と同じ場合があるため、固定の名前で見分ける。 */
    private static final String MORPHE_YOUTUBE = "app.morphe.android.youtube";

    /** 音楽アプリとしての宣言がなくても候補に出すアプリ。AndroidManifest.xml の queries にも書く。 */
    private static final List<String> VIDEO_APPS =
            Arrays.asList("com.google.android.youtube", MORPHE_YOUTUBE);

    private final Context context;
    private final PackageManager packages;

    MediaApps(Context context) {
        this.context = context;
        packages = context.getPackageManager();
    }

    /** 端末に入っている再生アプリと、listener に許可があれば今メディアを扱っているアプリ。 */
    Set<Player> find(ComponentName listener) {
        Set<Player> found = new HashSet<>();
        // 対象を広げるときは、AndroidManifest.xml の queries も合わせる。
        for (ResolveInfo service :
                packages.queryIntentServices(new Intent(MediaBrowserService.SERVICE_INTERFACE), 0)) {
            add(found, service.serviceInfo.packageName);
        }
        addActivities(
                found, new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_MUSIC));
        addActivities(
                found,
                new Intent(Intent.ACTION_VIEW)
                        .setDataAndType(Uri.parse("content://media/external/audio/media/1"), "audio/*"));
        for (String packageName : VIDEO_APPS) {
            if (name(packageName) != null) add(found, packageName);
        }
        try {
            for (MediaController controller :
                    context.getSystemService(MediaSessionManager.class).getActiveSessions(listener)) {
                add(found, controller.getPackageName());
            }
        } catch (SecurityException e) {
            // 通知へのアクセスがなくても、端末に入っているアプリからは選べる。
        }
        return found;
    }

    /** 音楽だけでなく、見ている動画も共有の対象になると分かっているアプリか。 */
    boolean isVideoApp(Player player) {
        return VIDEO_APPS.contains(player.packageName);
    }

    /** 画面に出す表記の順に並べる。 */
    SortedMap<String, Player> describe(Collection<Player> players) {
        SortedMap<String, Player> described =
                new TreeMap<>(
                        String.CASE_INSENSITIVE_ORDER.thenComparing(Comparator.naturalOrder()));
        for (Player player : players) described.put(describe(player), player);
        return described;
    }

    /** 同じ名前のアプリを見分けられるよう、パッケージ名を添える。名前が分からなければパッケージ名だけ。 */
    String describe(Player player) {
        String name;
        if (player.equals(Player.POWERAMP)) name = context.getString(R.string.share_poweramp);
        else if (player.equals(Player.YOUTUBE_MUSIC)) {
            name = context.getString(R.string.share_youtube_music);
        } else if (player.packageName.equals(MORPHE_YOUTUBE)) {
            name = context.getString(R.string.share_youtube_morphe);
        } else name = name(player.packageName);
        return name == null ? player.packageName : name + "\n" + player.packageName;
    }

    /** 入っていない、このアプリから見えない、または画像を読み込めなければ、代わりのアイコン。 */
    Drawable icon(Player player) {
        Drawable icon = null;
        try {
            ApplicationInfo app = packages.getApplicationInfo(player.packageName, 0);
            if (app.icon != 0) icon = packages.getDrawable(player.packageName, app.icon, app);
        } catch (PackageManager.NameNotFoundException e) {
            // 下で代わりのアイコンにする。
        }
        return icon == null ? context.getDrawable(R.drawable.ic_app_fallback) : icon;
    }

    private void addActivities(Set<Player> found, Intent intent) {
        for (ResolveInfo activity : packages.queryIntentActivities(intent, 0)) {
            add(found, activity.activityInfo.packageName);
        }
    }

    private void add(Set<Player> found, String packageName) {
        Player player = Player.fromPackage(packageName);
        if (player != null && !packageName.equals(context.getPackageName())) found.add(player);
    }

    /** 入っていない、またはこのアプリから見えなければ null。 */
    private String name(String packageName) {
        try {
            String name =
                    packages.getApplicationInfo(packageName, 0).loadLabel(packages).toString().trim();
            return name.isEmpty() ? null : name;
        } catch (PackageManager.NameNotFoundException e) {
            return null;
        }
    }
}
