import { and, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { musicArtwork, musicTrackLocalization } from "@/db/schema/music";
import {
  lookupDeezer,
  lookupTrackMetadata,
  type TrackLocalization,
} from "@/features/music/artwork-lookup";
import { isMusicPublic } from "@/features/music/is-music-public";
import { createArtworkUrlFinder } from "@/features/music/track-artwork";
import { buildListenKeys, cleanArtistName, cleanTrackTitle } from "@/features/music/track-identity";

const MAX_LOOKUPS = 3;
const MINUTE_MS = 60 * 1000;
// 検索中に処理が落ちても、この時間が過ぎれば別の処理が検索し直せる
const LEASE_MS = 2 * MINUTE_MS;
const FAILURE_RETRY_MS = 10 * MINUTE_MS;
const MISS_RETRY_MS = 12 * 60 * MINUTE_MS;
const FOUND_MS = 30 * 24 * 60 * MINUTE_MS;
// 日次の削除が遅れても YouTube の 30 日の保存上限を超えないよう、余裕を持って失効させる。
const YOUTUBE_MS = 27 * 24 * 60 * MINUTE_MS;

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
  const lease = { url: null, itunesUrl: null, expiresAt: new Date(now.getTime() + LEASE_MS) };
  const claimed = await db
    .insert(musicArtwork)
    .values({ trackKey, ...lease })
    .onConflictDoUpdate({
      target: musicArtwork.trackKey,
      // 再検索中や一時障害でも利用できる既知の画像だけ残す。Apple と YouTube は期限を延ばさない。
      set: {
        ...lease,
        url: sql`case when ${musicArtwork.url} ~ '^https://((cdn-images|e-cdns-images)[.]dzcdn[.]net|nicovideo[.]cdn[.]nimg[.]jp|coverartarchive[.]org)/' then ${musicArtwork.url} end`,
      },
      setWhere: lte(musicArtwork.expiresAt, now),
    })
    .returning({ expiresAt: musicArtwork.expiresAt, previousUrl: musicArtwork.url });
  return claimed[0];
}

async function lookUpTrack(track: ArtworkTrack) {
  try {
    const {
      url,
      itunesUrl = null,
      localization,
    } = await lookupTrackMetadata({
      title: cleanTrackTitle(track),
      artist: track.artist,
      durationMs: track.durationMs,
    });
    return url
      ? {
          outcome: "found" as const,
          url,
          itunesUrl,
          localization,
          keepMs: url.startsWith("https://i.ytimg.com/") ? YOUTUBE_MS : FOUND_MS,
        }
      : {
          outcome: "missed" as const,
          url: null,
          itunesUrl: null,
          localization,
          keepMs: MISS_RETRY_MS,
        };
  } catch {
    // 例外は曲名を含みうるので、中身はログに出さない
    console.error("[music] artwork lookup failed");
    return { outcome: "failed" as const, url: null, itunesUrl: null, keepMs: FAILURE_RETRY_MS };
  }
}

function buildLocalizationValues({
  title,
  artist,
  deezerTrackId,
  deezerArtistId,
}: TrackLocalization) {
  const { trackKey, artistKey } = buildListenKeys({ title, artist });
  return {
    localizedTrackKey: trackKey,
    localizedArtistKey: artistKey,
    title,
    artist,
    deezerTrackId,
    deezerArtistId,
  };
}

/** 長引いて別の処理に引き継がれていたら、画像も日本語名も上書きしない。 */
async function saveLookup({
  trackKey,
  leaseExpiresAt,
  url,
  itunesUrl,
  keepMs,
  localization,
}: {
  trackKey: string;
  leaseExpiresAt: Date;
  url: string | null;
  itunesUrl: string | null;
  keepMs: number;
  localization?: TrackLocalization;
}) {
  const result = { url, itunesUrl, expiresAt: new Date(Date.now() + keepMs) };
  const ownLease = and(
    eq(musicArtwork.trackKey, trackKey),
    eq(musicArtwork.expiresAt, leaseExpiresAt),
  );
  if (!localization) {
    await db.update(musicArtwork).set(result).where(ownLease);
    return;
  }

  const values = buildLocalizationValues(localization);
  // 画像だけが保存されると、期限の 30 日後まで日本語名を保存し直せない
  await db.transaction(async (tx) => {
    const saved = await tx
      .update(musicArtwork)
      .set(result)
      .where(ownLease)
      .returning({ trackKey: musicArtwork.trackKey });
    if (saved.length === 0) return;
    await tx
      .insert(musicTrackLocalization)
      .values({ trackKey, ...values })
      .onConflictDoUpdate({ target: musicTrackLocalization.trackKey, set: values });
  });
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
    const lease = await claimLookup({ trackKey });
    if (!lease) continue;

    const { outcome, ...result } = await lookUpTrack(track);
    await saveLookup({
      trackKey,
      leaseExpiresAt: lease.expiresAt,
      ...result,
      url: outcome === "failed" ? lease.previousUrl : result.url,
    });
    counts[outcome] += 1;
  }
  return counts;
}

/**
 * 渡された曲をすべて照合し、日本語名だけを保存して、結果ごとの曲数を返す。画像の保存先は読み書きしない。
 * 登録済みの曲は照合しない。1 曲の照合や保存に失敗しても残りへ進む。曲数と間隔は呼び出し側で抑える。
 */
export async function backfillTrackLocalization({ tracks }: { tracks: ArtworkTrack[] }) {
  const counts = { localized: 0, missed: 0, failed: 0, skipped: 0 };
  if (!isArtworkLookupEnabled() || tracks.length === 0) return counts;

  const candidates = new Map(tracks.map((track) => [buildListenKeys(track).trackKey, track]));
  const registered = await db
    .select({ trackKey: musicTrackLocalization.trackKey })
    .from(musicTrackLocalization)
    .where(inArray(musicTrackLocalization.trackKey, [...candidates.keys()]));
  for (const { trackKey } of registered) candidates.delete(trackKey);
  counts.skipped = registered.length;

  for (const [trackKey, track] of candidates) {
    try {
      const { localization } = await lookupDeezer({
        title: cleanTrackTitle(track),
        artist: cleanArtistName(track.artist),
        durationMs: track.durationMs,
      });
      if (!localization) {
        counts.missed += 1;
        continue;
      }
      // 照合中に受信側が登録した対応は上書きしない
      const saved = await db
        .insert(musicTrackLocalization)
        .values({ trackKey, ...buildLocalizationValues(localization) })
        .onConflictDoNothing()
        .returning({ trackKey: musicTrackLocalization.trackKey });
      counts[saved.length > 0 ? "localized" : "skipped"] += 1;
    } catch {
      // 例外は曲名を含みうるので、中身はログに出さない
      console.error("[music] track localization failed");
      counts.failed += 1;
    }
  }
  return counts;
}
