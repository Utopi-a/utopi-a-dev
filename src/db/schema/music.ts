import {
  bigint,
  boolean,
  doublePrecision,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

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
  // 受信した時点の位置。受信時刻は expires_at から逆算する
  positionMs: integer("position_ms"),
  // null でない行だけが、端末から定期的に届く再生状態を表す
  playbackSpeed: doublePrecision("playback_speed"),
  // 端末が送った今の曲だけの画像（Base64 の JPEG）。id は公開 URL に使い、画像が変わるたびに変える
  artworkId: uuid("artwork_id"),
  artworkJpeg: text("artwork_jpeg"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/**
 * 確認済みの録音と原曲の対応。行の無い録音は、自分の track_key をそのまま作品とみなす。
 * work_key は原曲の track_key で、さらに先へはたどらない。
 */
export const musicTrackWork = pgTable("music_track_work", {
  trackKey: text("track_key").primaryKey(),
  workKey: text("work_key").notNull(),
  originalTitle: text("original_title").notNull(),
  originalArtist: text("original_artist").notNull(),
  // false は原曲の別表記など。曲名にカバーの表記があっても、こちらを優先する
  isCover: boolean("is_cover").notNull(),
});

/**
 * 自動検索で見つけた曲の画像。expires_at までは結果を使い、検索し直さない。
 * url が null の行は、画像なし・検索の失敗・検索中のどれか。
 * itunes_url は Apple の画像と必ず組で出す購入リンクで、url と同時に書き換える。
 */
export const musicArtwork = pgTable("music_artwork", {
  trackKey: text("track_key").primaryKey(),
  url: text("url"),
  itunesUrl: text("itunes_url"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/**
 * 外部の検索で同じ録音と確かめた、日本語の曲名とアーティスト名。元の履歴とキーは書き換えない。
 * localized_* は日本語名から作ったキーで、別の表記で記録された同じ曲をまとめるのに使う。
 */
export const musicTrackLocalization = pgTable("music_track_localization", {
  trackKey: text("track_key").primaryKey(),
  localizedTrackKey: text("localized_track_key").notNull(),
  localizedArtistKey: text("localized_artist_key").notNull(),
  title: text("title").notNull(),
  artist: text("artist").notNull(),
  // 照合の根拠にした Deezer の ID
  deezerTrackId: bigint("deezer_track_id", { mode: "number" }).notNull(),
  deezerArtistId: bigint("deezer_artist_id", { mode: "number" }).notNull(),
});
