import { and, eq, exists, gt, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { musicArtwork, musicNowPlaying } from "@/db/schema/music";

type StoredNowPlaying = typeof musicNowPlaying.$inferSelect;
type NowPlaying = Omit<StoredNowPlaying, "id" | "artworkId" | "artworkJpeg">;
type PhoneArtwork = { [Key in "artworkId" | "artworkJpeg"]: NonNullable<StoredNowPlaying[Key]> };

const NO_PHONE_ARTWORK = { artworkId: null, artworkJpeg: null };

/** 期限内の同じ曲の再生状態が続いているときだけ、保存済みの画像を残す。 */
function keepPhoneArtwork({ nowPlaying, now }: { nowPlaying: NowPlaying; now: Date }) {
  const isSamePlayback = and(
    isNotNull(musicNowPlaying.playbackSpeed),
    gt(musicNowPlaying.expiresAt, now),
    eq(musicNowPlaying.title, nowPlaying.title),
    eq(musicNowPlaying.artist, nowPlaying.artist),
  );
  return {
    artworkId: sql`case when ${isSamePlayback} then ${musicNowPlaying.artworkId} end`,
    artworkJpeg: sql`case when ${isSamePlayback} then ${musicNowPlaying.artworkJpeg} end`,
  };
}

/**
 * 端末から定期的に届く再生状態は、常に今の曲を置き換える。
 * 曲の始まりにだけ届く Pano Scrobbler の通知は、期限内の再生状態があれば保存しない。
 * 同時に届いても順序が崩れないよう、判定は upsert の条件に含める。
 *
 * phoneArtwork は端末が送った画像。"keep" は保存済みの画像を引き継ぎ、省略すると消す。
 * 端末の画像が保存後の行に残ったかと、artworkTrackKey の曲に期限内の画像の検索結果があるかを、
 * 往復を増やさず同じ文で調べて返す。
 */
export async function saveNowPlaying({
  nowPlaying,
  now,
  phoneArtwork = null,
  artworkTrackKey,
}: {
  nowPlaying: NowPlaying;
  now: Date;
  phoneArtwork?: PhoneArtwork | "keep" | null;
  artworkTrackKey?: string;
}) {
  const isLive = nowPlaying.playbackSpeed !== null;
  const newArtwork = phoneArtwork === "keep" ? null : phoneArtwork;
  const save = db
    .insert(musicNowPlaying)
    .values({ id: "current", ...nowPlaying, ...newArtwork })
    .onConflictDoUpdate({
      target: musicNowPlaying.id,
      set: {
        ...nowPlaying,
        ...(phoneArtwork === "keep"
          ? keepPhoneArtwork({ nowPlaying, now })
          : (newArtwork ?? NO_PHONE_ARTWORK)),
      },
      setWhere: isLive
        ? undefined
        : or(isNull(musicNowPlaying.playbackSpeed), lte(musicNowPlaying.expiresAt, now)),
    });
  // 画像の保存先が使えないときのため、曲の指定が無ければ musicArtwork を参照しない
  const isArtworkCached = artworkTrackKey
    ? exists(
        db
          .select({ trackKey: musicArtwork.trackKey })
          .from(musicArtwork)
          .where(and(eq(musicArtwork.trackKey, artworkTrackKey), gt(musicArtwork.expiresAt, now))),
      )
    : sql`false`;
  const [saved] = await save.returning({
    hasPhoneArtwork: sql<boolean>`${isNotNull(musicNowPlaying.artworkId)}`,
    isArtworkCached: sql<boolean>`${isArtworkCached}`,
  });
  return saved ?? { hasPhoneArtwork: false, isArtworkCached: false };
}
