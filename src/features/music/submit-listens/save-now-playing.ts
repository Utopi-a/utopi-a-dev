import { and, eq, exists, gt, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { musicArtwork, musicNowPlaying } from "@/db/schema/music";

type NowPlaying = Omit<typeof musicNowPlaying.$inferSelect, "id">;

/**
 * 端末から定期的に届く再生状態は、常に今の曲を置き換える。
 * 曲の始まりにだけ届く Pano Scrobbler の通知は、期限内の再生状態があれば保存しない。
 * 同時に届いても順序が崩れないよう、判定は upsert の条件に含める。
 *
 * artworkTrackKey を渡すと、その曲に期限内の画像の検索結果があるかを、往復を増やさず同じ文で調べて返す。
 */
export async function saveNowPlaying({
  nowPlaying,
  now,
  artworkTrackKey,
}: {
  nowPlaying: NowPlaying;
  now: Date;
  artworkTrackKey?: string;
}) {
  const isLive = nowPlaying.playbackSpeed !== null;
  const save = db
    .insert(musicNowPlaying)
    .values({ id: "current", ...nowPlaying })
    .onConflictDoUpdate({
      target: musicNowPlaying.id,
      set: nowPlaying,
      setWhere: isLive
        ? undefined
        : or(isNull(musicNowPlaying.playbackSpeed), lte(musicNowPlaying.expiresAt, now)),
    });
  if (!artworkTrackKey) {
    await save;
    return false;
  }

  const unexpiredArtwork = db
    .select({ trackKey: musicArtwork.trackKey })
    .from(musicArtwork)
    .where(and(eq(musicArtwork.trackKey, artworkTrackKey), gt(musicArtwork.expiresAt, now)));
  const [saved] = await save.returning({
    isArtworkCached: sql<boolean>`${exists(unexpiredArtwork)}`,
  });
  return saved?.isArtworkCached ?? false;
}
