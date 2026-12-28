import { z } from "zod";
import type { ArtworkInput } from "@/features/music/artwork-lookup";
import { normalizeName } from "@/features/music/track-identity";

const SEARCH_URL = "https://musicbrainz.org/ws/2/recording/";
const COVER_ART_URL = "https://coverartarchive.org/release-group/";
const USER_AGENT = "utopi-a-music/1.0 (https://www.utopi-a.dev/music)";
const TIMEOUT_MS = 3_000;
const DURATION_TOLERANCE_MS = 3_000;
// MusicBrainz の上限は 1 秒に 1 回。タイマーの誤差で下回らないよう余裕を持たせる
const SEARCH_INTERVAL_MS = 1_100;
const MAX_SEARCH_WAIT_MS = 2_500;
// 同じ検索でも並び順が変わり、ライブ録音などが目的の録音より前に並ぶことがある
const SEARCH_LIMIT = 25;
const MAX_COVER_CHECKS = 2;

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const ALTERNATE_VERSIONS = [
  // 作品名の「ラブライブ！」はライブ録音ではない
  /(?<!\blove )\blive\b|(?<!ラブ)ライブ(?!ラリ)|ライヴ/,
  /\b(?:re)?mix(?:es|ed)?\b|リミックス|ミックス/,
  /\bcover(?:s|ed)?\b|\bkaraoke\b|(?<!ス)カバー|カヴァー|歌ってみた|カラオケ|オルゴール/,
  /\binst(?:rumental)?\b|\boff vocal\b|\bacoustic\b|インスト|アコースティック/,
  // take・size・cut は「Take Five」のような普通の作品名にも使われるので、別版を表す言い回しに限る
  /\bdemo\b|\bedit\b|\bver(?:sion)?\b|\balternat(?:e|ive)\b|デモ|サイズ|バージョン|ヴァージョン|\btake (?:#|no\. ?)?\d+\b|\b(?:first|early|alt\.?|another) take\b|\b(?:tv|anime|movie|game|radio|short|half|full)[ -]size\b|\b(?:director(?:s|['’]s|s['’])|radio|tv|movie|single|album|extended|vocal)[ -]cut\b/,
];

const searchResponse = z.object({
  recordings: z.array(
    z.object({
      title: z.string(),
      length: z.number().nullish(),
      disambiguation: z.string().nullish(),
      video: z.boolean().nullish(),
      "artist-credit": z.array(z.object({ name: z.string() })),
      releases: z
        .array(
          z.object({
            title: z.string(),
            status: z.string().nullish(),
            "release-group": z.object({
              id: z.string(),
              title: z.string().nullish(),
              "primary-type": z.string().nullish(),
              "secondary-types": z.array(z.string()).nullish(),
            }),
          }),
        )
        .nullish(),
    }),
  ),
});
type Recording = z.infer<typeof searchResponse>["recordings"][number];

let nextSearchAt = 0;

/** 混雑時に呼び出し元を長く待たせないよう、上限を超える順番待ちは後の再試行に任せる。 */
async function waitForSearchSlot({ minDelayMs = 0 }: { minDelayMs?: number } = {}) {
  const now = performance.now();
  const startAt = Math.max(now + minDelayMs, nextSearchAt);
  if (startAt - now > MAX_SEARCH_WAIT_MS) throw new Error("MusicBrainz search is busy");
  nextSearchAt = startAt + SEARCH_INTERVAL_MS;
  if (startAt > now) await new Promise((resolve) => setTimeout(resolve, Math.ceil(startAt - now)));
}

function quotePhrase(value: string) {
  return `"${value.replace(/["\\]/g, "\\$&")}"`;
}

function requestSearch(url: URL) {
  return fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/** 呼び出し元を長く待たせないよう、1〜2 秒後の再試行を指示された混雑だけを対象にする。 */
function getRetryDelayMs({ status, headers }: Response) {
  if (status !== 503 && status !== 429) return null;
  const retryAfter = headers.get("Retry-After");
  return retryAfter === "1" || retryAfter === "2" ? Number(retryAfter) * 1_000 : null;
}

async function searchRecordings({ title, artist }: ArtworkInput) {
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({
    query: `recording:${quotePhrase(title)} AND artist:${quotePhrase(artist)}`,
    fmt: "json",
    limit: String(SEARCH_LIMIT),
  }).toString();

  await waitForSearchSlot();
  let body: unknown;
  try {
    let response = await requestSearch(url);
    const retryDelayMs = getRetryDelayMs(response);
    if (retryDelayMs !== null) {
      await waitForSearchSlot({ minDelayMs: retryDelayMs });
      response = await requestSearch(url);
    }
    if (response.ok) body = await response.json();
  } catch {
    // 元の例外は曲名を含む URL や応答の一部を持つことがあるので、cause にも残さない
    throw new Error("MusicBrainz search failed");
  }
  const parsed = searchResponse.safeParse(body);
  if (!parsed.success) throw new Error("MusicBrainz search failed");
  return parsed.data.recordings;
}

function isAlternateVersion({ track, labels }: { track: ArtworkInput; labels: string[] }) {
  const requested = normalizeName(track.title);
  // つなげて調べると、作品名「First Love」と種別「Live」が「Love Live」に見えてしまう
  const found = labels.map(normalizeName);
  return ALTERNATE_VERSIONS.some(
    (marker) => !marker.test(requested) && found.some((label) => marker.test(label)),
  );
}

function isSameRecording({ track, recording }: { track: ArtworkInput; recording: Recording }) {
  const credits = recording["artist-credit"];
  return (
    !recording.video &&
    normalizeName(recording.title) === normalizeName(track.title) &&
    credits.length === 1 &&
    normalizeName(credits[0].name) === normalizeName(track.artist) &&
    (track.durationMs === null ||
      (recording.length != null &&
        Math.abs(recording.length - track.durationMs) <= DURATION_TOLERANCE_MS)) &&
    !isAlternateVersion({ track, labels: [recording.disambiguation ?? ""] })
  );
}

function rankPrimaryType(type: string | null | undefined) {
  if (type === "Single") return 0;
  return type === "Album" ? 1 : 2;
}

function findReleaseGroupIds({ track, recording }: { track: ArtworkInput; recording: Recording }) {
  const groups = (recording.releases ?? [])
    .filter(
      ({ status, title, "release-group": group }) =>
        status === "Official" &&
        UUID.test(group.id) &&
        !isAlternateVersion({
          track,
          labels: [title, group.title ?? "", ...(group["secondary-types"] ?? [])],
        }),
    )
    .map((release) => release["release-group"])
    .sort((a, b) => rankPrimaryType(a["primary-type"]) - rankPrimaryType(b["primary-type"]));
  return [...new Set(groups.map(({ id }) => id))];
}

async function hasCoverArt(url: string) {
  let status: number;
  try {
    ({ status } = await fetch(url, {
      method: "HEAD",
      headers: { "User-Agent": USER_AGENT },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }));
  } catch {
    throw new Error("Cover Art Archive lookup failed");
  }
  if (status === 200 || status === 307) return true;
  if (status === 404) return false;
  throw new Error(`Cover Art Archive lookup failed (HTTP ${status})`);
}

/**
 * 同じ録音が 1 件に決まるときだけ、公式の作品のジャケットの URL を返す。
 * 該当なしは null。障害で調べきれなかったときは、後で再試行できるように例外にする。
 */
export async function lookupMusicBrainzArtwork(track: ArtworkInput): Promise<string | null> {
  if (!track.title.trim() || !track.artist.trim()) return null;

  const matches = (await searchRecordings(track))
    .filter((recording) => isSameRecording({ track, recording }))
    .map((recording) => findReleaseGroupIds({ track, recording }))
    .filter((groupIds) => groupIds.length > 0);
  if (matches.length !== 1) return null;

  let failure: unknown;
  for (const groupId of matches[0].slice(0, MAX_COVER_CHECKS)) {
    const url = `${COVER_ART_URL}${groupId}/front-250`;
    try {
      if (await hasCoverArt(url)) return url;
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure) throw failure;
  return null;
}
