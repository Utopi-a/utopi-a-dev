package dev.utopia.nowplaying;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.media.MediaMetadata;
import java.io.ByteArrayOutputStream;

/** MediaMetadata に入っている画像だけを読む。画像の URI は、通信やファイルの読み取りになるため使わない。 */
final class ArtworkReader {
    private static final String[] KEYS = {
        MediaMetadata.METADATA_KEY_ART,
        MediaMetadata.METADATA_KEY_ALBUM_ART,
        MediaMetadata.METADATA_KEY_DISPLAY_ICON,
    };

    /** MediaMetadata は読むたびに別の Bitmap を返すため、前回と同じ画像かは画素で見分ける。 */
    private Bitmap lastThumbnail;
    private String lastJpeg;

    /** 縮小した JPEG を Base64 で返す。画像がないか、読めなければ null。 */
    String read(MediaMetadata metadata) {
        try {
            return readJpeg(metadata);
        } catch (RuntimeException e) {
            // 画像はほかのアプリが作ったもので、破棄済みや扱えない形式のことがある。曲の共有は画像なしで続ける。
            return null;
        }
    }

    private String readJpeg(MediaMetadata metadata) {
        Bitmap source = findBitmap(metadata);
        if (source == null) return null;
        Bitmap thumbnail = shrink(source, Artwork.MAX_EDGE);
        if (!thumbnail.sameAs(lastThumbnail)) {
            lastJpeg = Artwork.encode((edge, quality) -> compress(shrink(thumbnail, edge), quality));
            lastThumbnail = thumbnail;
        }
        return lastJpeg;
    }

    private static Bitmap findBitmap(MediaMetadata metadata) {
        for (String key : KEYS) {
            Bitmap bitmap = metadata.getBitmap(key);
            if (bitmap == null) continue;
            // HARDWARE の Bitmap は Canvas で縮小できない。
            return bitmap.getConfig() == Bitmap.Config.HARDWARE
                    ? bitmap.copy(Bitmap.Config.ARGB_8888, false)
                    : bitmap;
        }
        return null;
    }

    private static Bitmap shrink(Bitmap source, int maxEdge) {
        double scale =
                Math.min(1, (double) maxEdge / Math.max(source.getWidth(), source.getHeight()));
        int width = Math.max(1, (int) Math.round(source.getWidth() * scale));
        int height = Math.max(1, (int) Math.round(source.getHeight() * scale));
        Bitmap current = source;
        // 一度に半分より小さくすると、間の画素が捨てられて粗くなる。
        while (current.getWidth() >= width * 2 && current.getHeight() >= height * 2) {
            current = draw(current, current.getWidth() / 2, current.getHeight() / 2);
        }
        return draw(current, width, height);
    }

    private static Bitmap draw(Bitmap source, int width, int height) {
        Bitmap result = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        // JPEG は透過を持てず、そのままでは黒くなる。
        result.eraseColor(Color.WHITE);
        new Canvas(result)
                .drawBitmap(
                        source,
                        null,
                        new Rect(0, 0, width, height),
                        new Paint(Paint.FILTER_BITMAP_FLAG));
        return result;
    }

    private static byte[] compress(Bitmap bitmap, int quality) {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        return bitmap.compress(Bitmap.CompressFormat.JPEG, quality, output)
                ? output.toByteArray()
                : null;
    }
}
