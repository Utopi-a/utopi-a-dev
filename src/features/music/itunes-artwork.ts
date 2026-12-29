import { z } from "zod";
import type { ArtworkInput } from "@/features/music/artwork-lookup";
import { cleanArtistName, cleanTrackTitle, normalizeName } from "@/features/music/track-identity";
import { VIDEO_DURATION_TOLERANCE_MS } from "@/features/music/video-duration";

const SEARCH_URL = "https://itunes.apple.com/search";
const TIMEOUT_MS = 3_000;
const DURATION_TOLERANCE_MS = 3_000;
const SEARCH_LIMIT = 50;
// Apple の上限は 1 分に約 20 回で、正確な値は公開されていないため少し下で止める
const MAX_SEARCHES_PER_WINDOW = 18;
const SEARCH_WINDOW_MS = 60_000;

const CJK_CHARACTER = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;
const ARTWORK_HOST = /^is\d+-ssl\.mzstatic\.com$/;
const ARTWORK_PATH = /^\/image\/thumb\/.+\/100x100[a-z]*\.(?:jpg|png|webp)$/;
const ALBUM_PATH = /^\/jp\/album\/(?:[^/]+\/)?(\d+)$/;
const ALTERNATE_VERSIONS = [
  // 「ラブライブ！」「ドライブ」「アライブ」はライブ録音を表さない
  /(?<!\blove )\blive\b|(?<!ラブ|ド|ア)ライブ(?!ラリ)|ライヴ|\b(?:concert|tour|unplugged)\b|コンサート|ツアー/,
  /\b(?:re)?mix(?:es|ed)?\b|リミックス|ミックス/,
  /\bcover(?:s|ed)?\b|\bkaraoke\b|\btribute\b|originally performed|(?<!ス)カバー|カヴァー|歌ってみた|カラオケ|トリビュート|オルゴール/,
  /\binst(?:rumental)?s?\b|\boff vocal\b|\bacoustic\b|インスト|アコースティック/,
  /\b(?:demos?|edit|ver|version|remaster(?:ed)?|alternat(?:e|ive)|sped up|slowed)\b|デモ|バージョン|ヴァージョン|リマスター|エディット|\b(?:tv|anime|movie|game|radio|short|half|full)[ -]size\b|サイズ/,
];

const searchResponse = z.object({ results: z.array(z.unknown()) });
const appleId = z.number().int().positive();
const songResult = z.object({
  kind: z.literal("song"),
  trackPrice: z.number().positive(),
  currency: z.literal("JPY"),
  trackId: appleId,
  artistId: appleId,
  collectionId: appleId,
  trackName: z.string(),
  trackCensoredName: z.string().nullish(),
  artistName: z.string(),
  collectionName: z.string(),
  collectionArtistName: z.string().nullish(),
  collectionCensoredName: z.string().nullish(),
  trackTimeMillis: z.number().positive(),
  trackViewUrl: z.string(),
  artworkUrl100: z.string(),
});
type Song = z.infer<typeof songResult>;

let searchTimes: number[] = [];

/** 空きを待つと最長 1 分かかるため、上限に達したら待たずに後の再試行へ任せる。 */
function reserveSearch() {
  const now = performance.now();
  searchTimes = searchTimes.filter((time) => now - time < SEARCH_WINDOW_MS);
  if (searchTimes.length >= MAX_SEARCHES_PER_WINDOW) throw new Error("iTunes search is busy");
  searchTimes.push(now);
}

async function searchSongs({ title, artist }: { title: string; artist: string }) {
  const term = `${title} ${artist}`;
  const url = new URL(SEARCH_URL);
  url.search = new URLSearchParams({
    term,
    country: "JP",
    media: "music",
    entity: "song",
    limit: String(SEARCH_LIMIT),
    lang: CJK_CHARACTER.test(term) ? "ja_jp" : "en_us",
  }).toString();

  reserveSearch();
  let body: unknown;
  try {
    const response = await fetch(url, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.ok) body = await response.json();
  } catch {
    // 元の例外は曲名を含む URL や応答の一部を持つことがあるので、cause にも残さない
    throw new Error("iTunes search failed");
  }
  const parsed = searchResponse.safeParse(body);
  if (!parsed.success) throw new Error("iTunes search failed");
  return parsed.data.results.flatMap((result) => songResult.safeParse(result).data ?? []);
}

function isSameName(left: string, right: string) {
  const [a, b] = [left, right].map((name) => normalizeName(name).replaceAll(" ", ""));
  return a === b;
}

function isAlternateVersion({ title, song }: { title: string; song: Song }) {
  const requested = normalizeName(title);
  const labels = [
    song.trackCensoredName ?? "",
    song.collectionName,
    song.collectionCensoredName ?? "",
  ].map(normalizeName);
  return ALTERNATE_VERSIONS.some(
    (marker) => !marker.test(requested) && labels.some((label) => marker.test(label)),
  );
}

function pickClosestSong({ songs, durationMs }: { songs: Song[]; durationMs: number }) {
  // 同じ名義の別人が混ざると、どちらの曲かを名前と尺だけでは決められない
  if (new Set(songs.map(({ artistId }) => artistId)).size !== 1) return null;
  const difference = (song: Song) => Math.abs(song.trackTimeMillis - durationMs);
  const smallest = Math.min(...songs.map(difference));
  const closest = songs.filter((song) => difference(song) === smallest);
  return new Set(closest.map(({ artworkUrl100 }) => artworkUrl100)).size === 1 ? closest[0] : null;
}

function isSharedRelease(song: Song) {
  const credit = song.collectionArtistName;
  if (!credit) return false;
  const album = normalizeName(song.collectionName);
  if (/soundtrack|サウンドトラック/.test(album)) {
    return credit.split(/[,、]/).some((name) => isSameName(name, song.artistName));
  }
  // 複数名義のシリーズ盤は、巻番号の後に曲名そのものが付いたものだけに絞る。
  if (normalizeName(credit) !== "various artists") return false;
  for (const number of album.matchAll(/\b\d+ /g)) {
    if (isSameName(album.slice(number.index + number[0].length), song.trackName)) return true;
  }
  return false;
}

function selectRecording({ songs, durationMs }: { songs: Song[]; durationMs: number }) {
  const own = songs.filter(
    (s) => !s.collectionArtistName || isSameName(s.collectionArtistName, s.artistName),
  );
  const close = (s: Song) => Math.abs(s.trackTimeMillis - durationMs) <= DURATION_TOLERANCE_MS;
  const direct = own.filter(close);
  if (direct.length) return pickClosestSong({ songs: direct, durationMs });

  if (new Set(songs.map((song) => song.artistId)).size !== 1) return null;
  const shared = songs.filter((s) => close(s) && isSharedRelease(s));
  if (shared.length) return shared.length === 1 ? shared[0] : null;

  // MV 表記を含まない履歴もある。尺の差を広げるのは、同名シングルの長さを別の盤でも確認できた場合だけ。
  const singles = own.filter((s) => isSameName(s.collectionName, `${s.trackName} - Single`));
  const [single] = singles;
  if (singles.length !== 1 || !single) return null;
  const confirmed = own.some(
    (s) =>
      s.collectionId !== single.collectionId &&
      Math.abs(single.trackTimeMillis - s.trackTimeMillis) <= DURATION_TOLERANCE_MS,
  );
  return confirmed ? single : null;
}

function isArtworkUrl(value: string) {
  const url = URL.parse(value);
  return (
    url?.href === value &&
    url.origin === `https://${url.hostname}` &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    ARTWORK_HOST.test(url.hostname) &&
    ARTWORK_PATH.test(url.pathname)
  );
}

function buildItunesUrl({ trackViewUrl, trackId, collectionId }: Song) {
  const url = URL.parse(trackViewUrl);
  if (
    url?.origin !== "https://music.apple.com" ||
    ALBUM_PATH.exec(url.pathname)?.[1] !== String(collectionId) ||
    url.searchParams.getAll("i").join() !== String(trackId)
  ) {
    return null;
  }
  return `https://itunes.apple.com${url.pathname}?i=${trackId}&app=itunes`;
}

/**
 * 曲名・名義・尺で 1 曲に決まるときだけ、Apple が返したジャケットの URL と、その曲の iTunes Store の URL を返す。
 * 該当なしは null。障害や混雑で調べきれなかったときは、後で再試行できるように例外にする。
 */
export async function lookupItunesArtwork(
  track: ArtworkInput,
): Promise<{ url: string; itunesUrl: string } | null> {
  const { durationMs } = track;
  const title = cleanTrackTitle(track);
  const artist = cleanArtistName(track.artist).trim();
  if (durationMs === null || !title || !artist) return null;

  const songs = (await searchSongs({ title, artist })).filter(
    (song) =>
      isSameName(song.trackName, title) &&
      isSameName(song.artistName, artist) &&
      Math.abs(song.trackTimeMillis - durationMs) <= VIDEO_DURATION_TOLERANCE_MS &&
      !isAlternateVersion({ title, song }),
  );
  const song = selectRecording({ songs, durationMs });
  if (!song || !isArtworkUrl(song.artworkUrl100)) return null;
  const itunesUrl = buildItunesUrl(song);
  return itunesUrl ? { url: song.artworkUrl100, itunesUrl } : null;
}
