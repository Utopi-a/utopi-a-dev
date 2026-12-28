import { and, eq, gt, inArray, isNotNull, lte } from "drizzle-orm";
import { db } from "@/db";
import { musicArtwork } from "@/db/schema/music";
import { lookupArtwork } from "@/features/music/artwork-lookup";
import { isMusicPublic } from "@/features/music/is-music-public";
import { createArtworkUrlFinder } from "@/features/music/track-artwork";
import { buildListenKeys, cleanTrackTitle } from "@/features/music/track-identity";

const MAX_LOOKUPS = 3;
const MINUTE_MS = 60 * 1000;
// 検索中に処理が落ちても、この時間が過ぎれば別の処理が検索し直せる
const LEASE_MS = 2 * MINUTE_MS;
const FAILURE_RETRY_MS = 10 * MINUTE_MS;
const MISS_RETRY_MS = 12 * 60 * MINUTE_MS;
const FOUND_MS = 30 * 24 * 60 * MINUTE_MS;

type ArtworkTrack = {
  title: string;
  artist: string;
  durationMs: number | null;
  releaseMbid: string | null;
};

/** 曲名を外部へ送るのは、公開中で、検索も明示的に有効にしたときだけ。 */
export function isArtworkLookupEnabled() {
  return isMusicPublic() && process.env.MUSIC_ARTWORK_LOOKUP === "true";
}

export async function findCachedArtworkUrls({
  trackKeys,
  now,
}: {
  trackKeys: string[];
  now: Date;
}) {
  if (trackKeys.length === 0) return new Map<string, string | null>();
  const rows = await db
    .select({ trackKey: musicArtwork.trackKey, url: musicArtwork.url })
    .from(musicArtwork)
    .where(
      and(
        inArray(musicArtwork.trackKey, trackKeys),
        isNotNull(musicArtwork.url),
        gt(musicArtwork.expiresAt, now),
      ),
    );
  return new Map(rows.map(({ trackKey, url }) => [trackKey, url]));
}

async function findLookupCandidates({ tracks }: { tracks: ArtworkTrack[] }) {
  const findKnownUrl = createArtworkUrlFinder();
  const candidates = new Map<string, ArtworkTrack>();
  for (const track of tracks) {
    if (!findKnownUrl(track)) candidates.set(buildListenKeys(track).trackKey, track);
  }
  if (candidates.size === 0) return [];

  const cached = await db
    .select({ trackKey: musicArtwork.trackKey })
    .from(musicArtwork)
    .where(
      and(
        inArray(musicArtwork.trackKey, [...candidates.keys()]),
        gt(musicArtwork.expiresAt, new Date()),
      ),
    );
  for (const { trackKey } of cached) candidates.delete(trackKey);
  return [...candidates];
}

/** 期限の切れた行か、まだ無い行だけを取る。同時に呼ばれても、期限を受け取れるのは 1 つだけ。 */
async function claimLookup({ trackKey }: { trackKey: string }) {
  const now = new Date();
  const lease = { url: null, expiresAt: new Date(now.getTime() + LEASE_MS) };
  const claimed = await db
    .insert(musicArtwork)
    .values({ trackKey, ...lease })
    .onConflictDoUpdate({
      target: musicArtwork.trackKey,
      set: lease,
      setWhere: lte(musicArtwork.expiresAt, now),
    })
    .returning({ expiresAt: musicArtwork.expiresAt });
  return claimed[0]?.expiresAt;
}

async function lookUpTrack({ title, artist, durationMs }: ArtworkTrack) {
  try {
    const url = await lookupArtwork({
      title: cleanTrackTitle({ title, artist }),
      artist,
      durationMs,
    });
    return url
      ? { outcome: "found" as const, url, keepMs: FOUND_MS }
      : { outcome: "missed" as const, url: null, keepMs: MISS_RETRY_MS };
  } catch {
    // 例外は曲名を含みうるので、中身はログに出さない
    console.error("[music] artwork lookup failed");
    return { outcome: "failed" as const, url: null, keepMs: FAILURE_RETRY_MS };
  }
}

/**
 * 画像の分からない曲を、1 回の呼び出しで最大 3 曲だけ検索して保存し、結果ごとの曲数を返す。
 * 検索が無効なとき、画像が指定済みの曲、期限内の結果がある曲では外部に問い合わせない。
 * 続けて呼べば残りの曲へ進み、検索する曲が無くなるとすべて 0 になる。DB の失敗は例外のまま投げる。
 */
export async function refreshArtwork({ tracks }: { tracks: ArtworkTrack[] }) {
  const counts = { found: 0, missed: 0, failed: 0 };
  if (!isArtworkLookupEnabled()) return counts;

  const candidates = await findLookupCandidates({ tracks });
  for (const [trackKey, track] of candidates.slice(0, MAX_LOOKUPS)) {
    const leaseExpiresAt = await claimLookup({ trackKey });
    if (!leaseExpiresAt) continue;

    const { outcome, url, keepMs } = await lookUpTrack(track);
    // 長引いて別の処理に引き継がれていたら、その結果を上書きしない
    await db
      .update(musicArtwork)
      .set({ url, expiresAt: new Date(Date.now() + keepMs) })
      .where(and(eq(musicArtwork.trackKey, trackKey), eq(musicArtwork.expiresAt, leaseExpiresAt)));
    counts[outcome] += 1;
  }
  return counts;
}
