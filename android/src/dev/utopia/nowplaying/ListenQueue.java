package dev.utopia.nowplaying;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.DatabaseUtils;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/** 未送信の履歴と判定の途中経過。片方だけが残ると記録が重複するか欠けるため、同じ DB に置く。 */
final class ListenQueue extends SQLiteOpenHelper {
    static final class Entry {
        final long id;
        final String item;

        Entry(long id, String item) {
            this.id = id;
            this.item = item;
        }
    }

    private static final String NAME = "listens.db";
    /** 端末の時計が進んでいた記録は、時間がたてば受け付けられる。すぐには捨てない。 */
    private static final int MAX_REJECTIONS = 10;

    private final Context context;

    ListenQueue(Context context) {
        super(context, NAME, null, 1);
        this.context = context;
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        // 消した行の ID を使い回すと、全消去の前に始めた送信の完了処理が、後から入った記録を消してしまう。
        db.execSQL(
                "CREATE TABLE listen (id INTEGER PRIMARY KEY AUTOINCREMENT,"
                        + " item TEXT NOT NULL, rejections INTEGER NOT NULL DEFAULT 0)");
        db.execSQL("CREATE TABLE checkpoint (id INTEGER PRIMARY KEY CHECK (id = 0), value TEXT NOT NULL)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {}

    /** DB を作らずに確かめる。 */
    boolean exists() {
        return context.getDatabasePath(NAME).exists();
    }

    String checkpoint() {
        try (Cursor cursor = getReadableDatabase().rawQuery("SELECT value FROM checkpoint", null)) {
            return cursor.moveToFirst() ? cursor.getString(0) : "";
        }
    }

    /** 途中経過を保存する。item があれば、同じトランザクションで未送信に加える。 */
    void save(String item, String checkpoint) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            if (item != null) {
                ContentValues listen = new ContentValues();
                listen.put("item", item);
                db.insertOrThrow("listen", null, listen);
            }
            ContentValues progress = new ContentValues();
            progress.put("id", 0);
            progress.put("value", checkpoint);
            db.replaceOrThrow("checkpoint", null, progress);
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    /** players の記録だけを古い順に返す。断られたことのある記録は後回しにし、ほかの記録を巻き込まないよう 1 件だけで返す。 */
    List<Entry> nextBatch(int limit, Set<Player> players) {
        List<Entry> batch = new ArrayList<>();
        if (players.isEmpty()) return batch;
        List<String> conditions = new ArrayList<>();
        List<String> endings = new ArrayList<>();
        for (Player player : players) {
            conditions.add(endsWith(player));
            endings.add(ListenTracker.itemEnding(player.packageName));
        }
        try (Cursor cursor =
                getReadableDatabase()
                        .rawQuery(
                                "SELECT id, item, rejections FROM listen WHERE "
                                        + String.join(" OR ", conditions)
                                        + " ORDER BY rejections, id LIMIT " + limit,
                                endings.toArray(new String[0]))) {
            while (cursor.moveToNext()) {
                boolean rejectedBefore = cursor.getInt(2) > 0;
                if (rejectedBefore && !batch.isEmpty()) break;
                batch.add(new Entry(cursor.getLong(0), cursor.getString(1)));
                if (rejectedBefore) break;
            }
        }
        return batch;
    }

    void delete(List<Entry> entries) {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (Entry entry : entries) db.delete("listen", "id = " + entry.id, null);
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }

    /** 断られた回数を数え、上限に達した記録は捨てる。 */
    void recordRejection(Entry entry) {
        SQLiteDatabase db = getWritableDatabase();
        db.execSQL("UPDATE listen SET rejections = rejections + 1 WHERE id = " + entry.id);
        db.delete("listen", "rejections >= " + MAX_REJECTIONS, null);
    }

    int count(Player player) {
        return (int)
                DatabaseUtils.queryNumEntries(
                        getReadableDatabase(),
                        "listen",
                        endsWith(player),
                        new String[] {ListenTracker.itemEnding(player.packageName)});
    }

    private static String endsWith(Player player) {
        return "substr(item, -" + ListenTracker.itemEnding(player.packageName).length() + ") = ?";
    }

    void clear() {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            db.delete("listen", null, null);
            db.delete("checkpoint", null, null);
            db.setTransactionSuccessful();
        } finally {
            db.endTransaction();
        }
    }
}
