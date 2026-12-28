import { integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** 再生アプリが「聴いた」と確定した記録。実際に聴いた長さは送られてこないので持たない。 */
export const musicListen = pgTable(
  "music_listen",
  {
    listenedAt: timestamp("listened_at", { withTimezone: true }).notNull(),
    // 表記ゆれをそろえた名前のハッシュ。名前のままだと、長い名前で索引の行の上限を超える
    trackKey: text("track_key").notNull(),
    artistKey: text("artist_key").notNull(),
    title: text("title").notNull(),
    artist: text("artist").notNull(),
    album: text("album"),
    durationMs: integer("duration_ms"),
    mediaPlayer: text("media_player"),
    releaseMbid: uuid("release_mbid"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.listenedAt, table.trackKey] })],
);

/** 再生中の曲。確定した記録とは混ぜず、常に 1 行だけを上書きする。 */
export const musicNowPlaying = pgTable("music_now_playing", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  artist: text("artist").notNull(),
  album: text("album"),
  durationMs: integer("duration_ms"),
  mediaPlayer: text("media_player"),
  releaseMbid: uuid("release_mbid"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
