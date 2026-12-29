import { and, asc, desc, eq, isNull, like, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { musicArtwork, musicListen } from "@/db/schema/music";
import { isArtworkLookupEnabled, refreshArtwork } from "@/features/music/artwork-cache";
import { buildListenKeys } from "@/features/music/track-identity";

async function findDueTracks() {
  const track = db
    .selectDistinctOn([musicListen.trackKey], {
      trackKey: musicListen.trackKey,
      title: musicListen.title,
      artist: musicListen.artist,
      durationMs: musicListen.durationMs,
      releaseMbid: musicListen.releaseMbid,
      addedAt: sql`min(${musicListen.createdAt}) over (partition by ${musicListen.trackKey})`.as(
        "added_at",
      ),
    })
    .from(musicListen)
    .where(isNull(musicListen.releaseMbid))
    // 再生時間があるほうが、同名の別録音を取り違えにくい
    .orderBy(
      musicListen.trackKey,
      sql`${musicListen.durationMs} is null`,
      desc(musicListen.listenedAt),
    )
    .as("track");

  const tracks = await db
    .select({
      trackKey: track.trackKey,
      title: track.title,
      artist: track.artist,
      durationMs: track.durationMs,
      releaseMbid: track.releaseMbid,
    })
    .from(track)
    .leftJoin(musicArtwork, eq(musicArtwork.trackKey, track.trackKey))
    .where(or(isNull(musicArtwork.trackKey), lte(musicArtwork.expiresAt, new Date())))
    // 未検索の曲は記録した時刻から待っているとみなす。検索した曲は期限が延びて列の後ろへ回る
    .orderBy(asc(sql`coalesce(${musicArtwork.expiresAt}, ${track.addedAt})`), track.trackKey);

  // 整形規則が変わる前のキーは検索しても行が更新されず、列の先頭に残り続ける
  return tracks.filter((row) => buildListenKeys(row).trackKey === row.trackKey);
}

/**
 * 履歴のうち画像が未検索か期限切れの曲を、長く待っているものから検索し、結果ごとの曲数を返す。
 * 手動で画像を指定した曲の除外、排他、1 回の上限は refreshArtwork に任せる。
 * そのため件数を絞らずに渡す。先に絞ると、手動指定の曲だけで枠が埋まりうる。
 */
export async function retryArtwork() {
  // 再生履歴に残らなかった曲や公開停止中の曲も YouTube の削除期限の対象になる。
  await db
    .update(musicArtwork)
    .set({ url: null })
    .where(
      and(like(musicArtwork.url, "https://i.ytimg.com/%"), lte(musicArtwork.expiresAt, new Date())),
    );
  return refreshArtwork({ tracks: isArtworkLookupEnabled() ? await findDueTracks() : [] });
}
