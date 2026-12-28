import { isNull, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { musicNowPlaying } from "@/db/schema/music";

type NowPlaying = Omit<typeof musicNowPlaying.$inferSelect, "id">;

/**
 * 端末から定期的に届く再生状態は、常に今の曲を置き換える。
 * 曲の始まりにだけ届く Pano Scrobbler の通知は、期限内の再生状態があれば保存しない。
 * 同時に届いても順序が崩れないよう、判定は upsert の条件に含める。
 */
export async function saveNowPlaying({ nowPlaying, now }: { nowPlaying: NowPlaying; now: Date }) {
  const isLive = nowPlaying.playbackSpeed !== null;
  await db
    .insert(musicNowPlaying)
    .values({ id: "current", ...nowPlaying })
    .onConflictDoUpdate({
      target: musicNowPlaying.id,
      set: nowPlaying,
      setWhere: isLive
        ? undefined
        : or(isNull(musicNowPlaying.playbackSpeed), lte(musicNowPlaying.expiresAt, now)),
    });
}
