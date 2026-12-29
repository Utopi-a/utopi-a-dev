import { z } from "zod";
import { normalizeName } from "@/features/music/track-identity";
import { VIDEO_DURATION_TOLERANCE_MS } from "@/features/music/video-duration";

const SEARCH_URL = "https://snapshot.search.nicovideo.jp/api/v2/snapshot/video/contents/search";
const THUMB_INFO_URL = "https://ext.nicovideo.jp/api/getthumbinfo/";
const TIMEOUT_MS = 3_000;
const DURATION_TOLERANCE_MS = 2_000;

const THUMBNAIL_URL = /^https:\/\/nicovideo\.cdn\.nimg\.jp\/thumbnails\/(\d+)\/(\d+)(?:\.\d+)?$/;

const searchResponse = z.object({
  data: z.array(
    z.object({
      contentId: z.string(),
      title: z.string(),
      lengthSeconds: z.number(),
      thumbnailUrl: z.string().nullish(),
    }),
  ),
});

type Track = { title: string; artist: string; durationMs: number | null };

/**
 * 題名・長さ・投稿者名がすべて一致する動画が 1 本に決まるときだけ、そのサムネイルを返す。
 * 該当なしは null。通信の失敗や想定外の応答は、後で再試行できるように例外にする。
 */
export async function lookupNicoArtwork({
  title,
  artist,
  durationMs,
}: Track): Promise<string | null> {
  if (durationMs === null || !title.trim() || !artist.trim()) return null;

  const videos = await searchVideos(title);
  const candidates = videos.filter(
    (video) =>
      normalizeName(video.title) === normalizeName(title) &&
      video.lengthSeconds > 0 &&
      Math.abs(video.lengthSeconds * 1000 - durationMs) <= VIDEO_DURATION_TOLERANCE_MS,
  );
  const close = candidates.filter(
    (video) => Math.abs(video.lengthSeconds * 1000 - durationMs) <= DURATION_TOLERANCE_MS,
  );
  const matches = close.length ? close : candidates;
  if (matches.length !== 1) return null;

  const [{ contentId, thumbnailUrl }] = matches;
  if (!thumbnailUrl || findNicoVideoId({ thumbnailUrl }) !== contentId) return null;

  const uploader = await fetchUploaderName(contentId);
  if (uploader === null || normalizeName(uploader) !== normalizeName(artist)) return null;
  return thumbnailUrl;
}

/** サムネイルの URL にある 2 つの番号が一致するときだけ、動画の ID を返す。 */
export function findNicoVideoId({ thumbnailUrl }: { thumbnailUrl: string }) {
  const [, directory, file] = THUMBNAIL_URL.exec(thumbnailUrl) ?? [];
  return directory && directory === file ? `sm${directory}` : null;
}

async function searchVideos(title: string) {
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({
    q: title,
    targets: "title",
    fields: "contentId,title,lengthSeconds,thumbnailUrl",
    _sort: "-viewCounter",
    _limit: "5",
    _context: "utopi-a.dev",
  }).toString();

  const response = await fetchMetadata(url);
  // 検索式として解釈できない題名は、再試行しても結果が変わらない
  if (response.status === 400) return [];
  if (!response.ok) throw new Error(`ニコニコの動画検索に失敗 (HTTP ${response.status})`);

  // JSON の構文エラーは応答の一部を含み、ログに曲名が残るので、元の例外を渡さない
  const body: unknown = await response.json().catch(() => null);
  const { data } = searchResponse.safeParse(body);
  if (!data) throw new Error("ニコニコの動画検索の応答が不正");
  return data.data;
}

async function fetchUploaderName(videoId: string) {
  const response = await fetchMetadata(new URL(videoId, THUMB_INFO_URL));
  if (!response.ok) throw new Error(`ニコニコの動画情報の取得に失敗 (HTTP ${response.status})`);

  const xml = await response.text();
  const status = /<nicovideo_thumb_response\s+status="(ok|fail)"/.exec(xml)?.[1];
  if (!status) throw new Error("ニコニコの動画情報の応答が不正");
  // 削除・非公開の動画は fail になり、退会した投稿者の動画には名前がない
  const name = /<user_nickname>([^<]*)<\/user_nickname>/.exec(xml)?.[1];
  return status === "ok" && name ? decodeXmlText(name) : null;
}

function fetchMetadata(url: URL) {
  return fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXmlText(text: string) {
  return text.replace(
    /&(?:#(\d{1,6})|#x([\da-f]{1,5})|(amp|lt|gt|quot|apos));/gi,
    (_, decimal?: string, hex?: string, name?: string) =>
      name
        ? XML_ENTITIES[name.toLowerCase()]
        : String.fromCodePoint(decimal ? Number(decimal) : Number.parseInt(hex ?? "", 16)),
  );
}
