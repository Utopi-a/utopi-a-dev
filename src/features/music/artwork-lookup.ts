import { z } from "zod";
import { artworkArtistName } from "@/features/music/artwork-artist";
import { lookupItunesArtwork } from "@/features/music/itunes-artwork";
import { lookupMusicBrainzArtwork } from "@/features/music/musicbrainz-artwork";
import { lookupNicoArtwork } from "@/features/music/nico-artwork";
import { cleanArtistName, cleanTrackTitle, normalizeName } from "@/features/music/track-identity";
import { VIDEO_DURATION_TOLERANCE_MS } from "@/features/music/video-duration";

export type ArtworkInput = { title: string; artist: string; durationMs: number | null };

const localizedName = z
  .string()
  .max(500)
  // PostgreSQL の text は NUL を保存できない
  .refine((name) => !name.includes("\0"));
const deezerId = z.number().int().positive();
const trackLocalization = z.object({
  title: localizedName,
  artist: localizedName,
  deezerTrackId: deezerId,
  deezerArtistId: deezerId,
});
export type TrackLocalization = z.infer<typeof trackLocalization>;

const REQUEST_TIMEOUT_MS = 3_000;
const DURATION_TOLERANCE_MS = 3_000;
const SINGLE_RESULT_TOLERANCE_MS = 1_000;
const YOUTUBE_REFUSAL_COOLDOWN_MS = 60 * 60 * 1_000;

const DEEZER_COVER_URL =
  /^https:\/\/(?:e-cdns-images|cdn-images)\.dzcdn\.net\/images\/cover\/([0-9a-f]{32})\/250x250-000000-80-0-0\.jpg$/;
// 空文字列の MD5。Deezer は画像の無い作品にもこの値で仮の画像を返す
const EMPTY_COVER_HASH = "d41d8cd98f00b204e9800998ecf8427e";

const CJK_CHARACTER = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;
const JAPANESE_CHARACTER = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u;
const LIVE = /(?<!\blove )\blive\b|(?<!ラブ|ド|ア)ライブ(?!ラリ)|ライヴ/;
const REMIX = /\b(?:re)?mix\b|リミックス|ミックス/;
const COVER =
  /\bcover(?:s|ed)?\b|\bkaraoke\b|originally performed|(?<!ス)カバー|カヴァー|歌ってみた|カラオケ|オルゴール/;
const INSTRUMENTAL = /\binstrumental\b|\boff vocal\b|\bacoustic\b|インスト|アコースティック/;
const VERSION_MARKERS = [LIVE, REMIX, COVER, INSTRUMENTAL];
const FEATURING = /\b(?:feat|ft|featuring)\b|フィーチャリング/;
const EDITION =
  /\b(?:ver|version|edit|edition|remaster(?:ed)?|demo|extended|sped up|slowed)\b|バージョン|ヴァージョン|リマスター|エディット|エディション/;
const TITLE_PART = /[([【]| [-–—/|] /g;

const LEADING_LABEL = /^\s*[[［【(（]([^[\]［］【】()（）]*)[\]］】)）]\s*(\S.*)$/;
const TRAILING_LABEL = /^\s*(\S.*?)\s*[[［【(（]([^[\]［］【】()（）]*)[\]］】)）]\s*$/;
const VIDEO_LABEL =
  /^(?:official|公式|(?:(?:official|公式) ?)?(?:mv|m\/v|music video)|official video)$/;
const COVER_LABEL = /^(?:cover|covered|歌ってみた|カバー|カヴァー)$/;
const COVER_CREDIT =
  /^(\S.*?)\s*(?:[/／|｜–—-]\s*)?[[［【(（]?\s*\bcover(?:ed)? by[\s:：]+(.+?)[\]］】)）]?$/i;
const PERFORMER_DELIMITER = /\s*[&,、×]\s*| x /;
// 歌唱者名の後ろに付いた版の表記や補足は名前と切り分けられないので、採用しない
const CREDIT_EXTRA = /[[\]【】()#|/]|\b(?:shorts?|teaser|trailer|preview|reaction)\b|予告|切り抜き/;
const NAME_SEPARATOR = / [|–—-] |\s*\/\s*/;
const UNOFFICIAL_CHANNEL =
  /\b(?:fans?|fanclub|unofficial|covers?|clips?|lyrics?|karaoke|nightcore|remix(?:es)?|archives?|playlists?|music|translations?|subs?)\b|ファン|応援|非公式|切り抜き|まとめ|歌詞|カラオケ|翻訳/;

const deezerTrack = z.object({
  id: z.number(),
  title: z.string(),
  title_version: z.string().nullish(),
  duration: z.number(),
  artist: z.object({ id: z.number(), name: z.string() }),
  album: z.object({ title: z.string(), cover_medium: z.string().nullish() }),
});
type DeezerTrack = z.infer<typeof deezerTrack>;
const deezerTracks = z.object({ total: z.number(), data: z.array(deezerTrack) });

const deezerArtists = z.object({
  data: z.array(z.object({ id: z.number(), name: z.string() })),
});

const youtubeVideos = z.object({
  items: z.array(
    z.object({
      id: z.object({ videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/) }),
      snippet: z.object({ title: z.string(), channelTitle: z.string() }),
    }),
  ),
});

async function fetchJson<T>({
  provider,
  url,
  headers,
  schema,
  onHttpError,
}: {
  provider: string;
  url: URL;
  headers: Record<string, string>;
  schema: z.ZodType<T>;
  onHttpError?: (status: number) => void;
}): Promise<T> {
  let body: unknown;
  try {
    const response = await fetch(url, {
      headers,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.ok) body = await response.json();
    else onHttpError?.(response.status);
  } catch {
    // fetch の例外文はヘッダーの値（API キー）を含むことがあるため、cause にも残さない
    throw new Error(`${provider} search failed`);
  }
  // Deezer は利用上限の超過も HTTP 200 で返すので、本文の形で失敗を見分ける
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new Error(`${provider} search failed`);
  return parsed.data;
}

function searchDeezer<T>({
  path,
  query,
  limit,
  language,
  schema,
}: {
  path: "/search" | "/search/artist";
  query: string;
  limit: number;
  language: "en" | "ja";
  schema: z.ZodType<T>;
}) {
  const url = new URL(path, "https://api.deezer.com");
  url.search = new URLSearchParams({ q: query, limit: String(limit) }).toString();
  return fetchJson({ provider: "Deezer", url, headers: { "Accept-Language": language }, schema });
}

function isSameName(left: string, right: string) {
  return normalizeName(left) === normalizeName(right);
}

/** 片方だけが日本語などの表記なら、翻訳された名前の可能性がある。同じ文字種で違う名前は別物とみなす。 */
function isTranslatable(left: string, right: string) {
  return CJK_CHARACTER.test(left) !== CJK_CHARACTER.test(right);
}

function isSameVersion({ track, candidate }: { track: ArtworkInput; candidate: DeezerTrack }) {
  const requested = normalizeName(track.title);
  const found = normalizeName(`${candidate.title} ${candidate.title_version ?? ""}`);
  const album = normalizeName(candidate.album.title);
  return (
    VERSION_MARKERS.every((marker) => marker.test(requested) === marker.test(found)) &&
    // カバー集に入った本人の歌唱は正しい一致なので、作品名で見るのはライブとリミックスだけにする
    [LIVE, REMIX].every((marker) => marker.test(requested) || !marker.test(album))
  );
}

function isWithinDuration({
  track,
  candidate,
  toleranceMs,
}: {
  track: ArtworkInput;
  candidate: DeezerTrack;
  toleranceMs: number;
}) {
  return (
    track.durationMs !== null &&
    Math.abs(candidate.duration * 1_000 - track.durationMs) <= toleranceMs
  );
}

/** 版の表記が曲名に出ていない録音は、名前を採用すると別版と区別できなくなる。 */
function showsVersionInTitle({ title, title_version }: DeezerTrack) {
  return normalizeName(title).includes(normalizeName(title_version ?? ""));
}

/** 翻訳の前後で、客演・版・副題のどれかが消えたり増えたりしていないかを見る。 */
function hasSameTitleParts(left: string, right: string) {
  const [a, b] = [normalizeName(left), normalizeName(right)];
  return (
    [FEATURING, EDITION].every((marker) => marker.test(a) === marker.test(b)) &&
    (a.match(TITLE_PART)?.length ?? 0) === (b.match(TITLE_PART)?.length ?? 0)
  );
}

function readLocalization({
  track,
  found,
}: {
  track: ArtworkInput;
  found: DeezerTrack;
}): TrackLocalization | undefined {
  const names = [
    { input: track.title, name: found.title.trim() },
    { input: track.artist, name: found.artist.name.trim() },
  ].map(({ input, name }) => ({ input, name, isJapanese: JAPANESE_CHARACTER.test(name) }));
  if (!names.some(({ isJapanese }) => isJapanese)) return undefined;
  if (names.some(({ input, name, isJapanese }) => !isJapanese && !isSameName(input, name))) {
    return undefined;
  }
  const [title, artist] = names.map(({ input, name, isJapanese }) => (isJapanese ? name : input));
  return trackLocalization.safeParse({
    title,
    artist,
    deezerTrackId: found.id,
    deezerArtistId: found.artist.id,
  }).data;
}

function readDeezerCover({ album }: DeezerTrack) {
  const hash = DEEZER_COVER_URL.exec(album.cover_medium ?? "")?.[1];
  if (!hash || hash === EMPTY_COVER_HASH || /^0+$/.test(hash)) return null;
  return album.cover_medium ?? null;
}

function pickExactCover({ track, matches }: { track: ArtworkInput; matches: DeezerTrack[] }) {
  if (new Set(matches.map(({ artist }) => artist.id)).size !== 1) return null;
  const covers = new Set(matches.map(readDeezerCover).filter((cover) => cover !== null));
  // 再生時間が無いと、同名の別録音が別の作品に入っている場合と区別できない
  if (track.durationMs === null && covers.size > 1) return null;
  return covers.values().next().value ?? null;
}

async function searchArtistIds(artist: string) {
  const { data } = await searchDeezer({
    path: "/search/artist",
    query: artist,
    limit: 5,
    // 日本語で探すと英語の名義まで翻訳されて返り、入力と比べられない
    language: CJK_CHARACTER.test(artist) ? "ja" : "en",
    schema: deezerArtists,
  });
  return new Set(data.filter(({ name }) => isSameName(name, artist)).map(({ id }) => id));
}

async function isSingleResultMatch({
  track,
  candidate,
  findArtistIds,
}: {
  track: ArtworkInput;
  candidate: DeezerTrack;
  findArtistIds: () => Promise<Set<number>>;
}) {
  if (!isWithinDuration({ track, candidate, toleranceMs: SINGLE_RESULT_TOLERANCE_MS })) {
    return false;
  }
  // 客演名は録音の識別に残し、検索結果が 1 件で名義と尺が一致した画像に限って補足を許す
  const title = normalizeName(candidate.title);
  const base = title.replace(/ \(feat\. [^()]+\)$/, "");
  if (base !== title && isSameName(base, track.title)) {
    return !candidate.title_version?.trim() && isSameName(candidate.artist.name, track.artist);
  }
  if (
    !isSameName(candidate.title, track.title) &&
    !(isTranslatable(candidate.title, track.title) && isTranslatable(base, track.title))
  ) {
    return false;
  }
  if (isSameName(candidate.artist.name, track.artist)) return true;
  return (await findArtistIds()).has(candidate.artist.id);
}

/** 英語の曲名と名義がどちらも一致した録音を、同じ ID の日本語の詳細で確かめる。 */
async function localizeExactMatch({
  track,
  matches,
}: {
  track: ArtworkInput;
  matches: DeezerTrack[];
}) {
  const [match] = matches;
  if (track.durationMs === null || matches.length !== 1 || !match || !showsVersionInTitle(match)) {
    return undefined;
  }
  let found: DeezerTrack;
  try {
    found = await fetchJson({
      provider: "Deezer",
      url: new URL(`/track/${match.id}`, "https://api.deezer.com"),
      headers: { "Accept-Language": "ja" },
      schema: deezerTrack,
    });
  } catch {
    // 日本語名は補足なので、取得できなくても見つけた画像は返す
    return undefined;
  }
  if (
    found.id !== match.id ||
    found.artist.id !== match.artist.id ||
    !isWithinDuration({ track, candidate: found, toleranceMs: DURATION_TOLERANCE_MS }) ||
    !isSameVersion({ track, candidate: found }) ||
    !showsVersionInTitle(found) ||
    !hasSameTitleParts(track.title, found.title)
  ) {
    return undefined;
  }
  return readLocalization({ track, found });
}

/** 日本語の曲名が一致し、英語の名義だけが違う録音を、アーティストの ID で確かめる。 */
async function localizeArtist({
  track,
  candidates,
  findArtistIds,
}: {
  track: ArtworkInput;
  candidates: DeezerTrack[];
  findArtistIds: () => Promise<Set<number>>;
}) {
  if (!JAPANESE_CHARACTER.test(track.title) || CJK_CHARACTER.test(track.artist)) return undefined;
  const sameTitle = candidates.filter(
    (candidate) =>
      isSameName(candidate.title, track.title) &&
      JAPANESE_CHARACTER.test(candidate.artist.name) &&
      isWithinDuration({ track, candidate, toleranceMs: SINGLE_RESULT_TOLERANCE_MS }) &&
      showsVersionInTitle(candidate),
  );
  if (sameTitle.length === 0) return undefined;
  let artistIds: Set<number>;
  try {
    artistIds = await findArtistIds();
  } catch {
    return undefined;
  }
  const [found, ...others] = sameTitle.filter(({ artist }) => artistIds.has(artist.id));
  return found && others.length === 0 ? readLocalization({ track, found }) : undefined;
}

export async function lookupDeezer(
  track: ArtworkInput,
): Promise<{ url: string | null; localization?: TrackLocalization }> {
  const query = `${track.title} ${track.artist}`;
  // 指定しないと、サーバーの地域によって曲名やアーティスト名の表記が変わる
  const language = CJK_CHARACTER.test(query) ? "ja" : "en";
  const { total, data } = await searchDeezer({
    path: "/search",
    query,
    limit: 10,
    language,
    schema: deezerTracks,
  });
  const candidates = data.filter(
    (candidate) =>
      isSameVersion({ track, candidate }) &&
      (track.durationMs === null ||
        isWithinDuration({ track, candidate, toleranceMs: DURATION_TOLERANCE_MS })),
  );
  const matches = candidates.filter(
    ({ title, artist }) => isSameName(title, track.title) && isSameName(artist.name, track.artist),
  );
  if (matches.length > 0) {
    return {
      url: pickExactCover({ track, matches }),
      localization: language === "en" ? await localizeExactMatch({ track, matches }) : undefined,
    };
  }

  // 画像と日本語名の両方で使うので、問い合わせは 1 回にまとめる
  let artistIds: Promise<Set<number>> | undefined;
  const findArtistIds = () => {
    artistIds ??= searchArtistIds(track.artist);
    return artistIds;
  };
  const single = total === 1 && data.length === 1 ? candidates[0] : undefined;
  const cover = single ? readDeezerCover(single) : null;
  const isCoverMatch =
    single && cover && (await isSingleResultMatch({ track, candidate: single, findArtistIds }));
  return {
    url: isCoverMatch ? cover : null,
    localization: await localizeArtist({ track, candidates, findArtistIds }),
  };
}

/** YouTube の検索結果は、題名の記号を HTML の文字参照にして返す。 */
function decodeYoutubeText(text: string) {
  return text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");
}

/** 「しぐれうい / Ui Shigure」のように同じ名前を日本語と英字で並べた名義は、それぞれの表記も返す。 */
function readArtistNames(artist: string) {
  const name = normalizeName(cleanArtistName(artist));
  const parts = name.split(NAME_SEPARATOR);
  const [left, right] = parts;
  const isBilingual =
    parts.length === 2 &&
    parts.every((part) => /\p{L}/u.test(part)) &&
    isTranslatable(left, right) &&
    !UNOFFICIAL_CHANNEL.test(name);
  return isBilingual ? [name, left, right] : [name];
}

/** 併記の片側どうしだけが同じ名義は、別人の可能性があるので同じとみなさない。 */
function isSameArtist(left: string[], right: string[]) {
  return left.includes(right[0]) || right.includes(left[0]);
}

function removeLabels(title: string) {
  let name = title;
  let isCover = false;
  for (;;) {
    const [, leadingLabel = "", afterLabel = ""] = LEADING_LABEL.exec(name) ?? [];
    const [, beforeLabel = "", trailingLabel = ""] = TRAILING_LABEL.exec(name) ?? [];
    const found = [
      { label: normalizeName(leadingLabel), rest: afterLabel },
      { label: normalizeName(trailingLabel), rest: beforeLabel },
    ].find(({ label }) => VIDEO_LABEL.test(label) || COVER_LABEL.test(label));
    if (!found) return { name, isCover };
    isCover ||= COVER_LABEL.test(found.label);
    name = found.rest;
  }
}

function removeTrailingArtist({ title, artistNames }: { title: string; artistNames: string[] }) {
  for (const artist of artistNames) {
    const name = cleanTrackTitle({ title, artist });
    if (name !== title.trim()) return name;
  }
  return title;
}

type SungTitle = { song: string; isCover: boolean; credit: string | null };

/** 動画の題名を、曲名・カバーかどうか・「covered by」の歌唱者に分ける。 */
function readSungTitle({
  title,
  artistNames,
}: {
  title: string;
  artistNames: string[];
}): SungTitle {
  const outer = removeLabels(title);
  const [, coveredSong, performers] = COVER_CREDIT.exec(outer.name) ?? [];
  const inner = removeLabels(
    coveredSong ?? removeTrailingArtist({ title: outer.name, artistNames }),
  );
  return {
    song: normalizeName(inner.name),
    isCover: outer.isCover || inner.isCover || performers !== undefined,
    credit: performers === undefined ? null : normalizeName(performers),
  };
}

function readPerformers(credit: string) {
  return new Set(credit.split(PERFORMER_DELIMITER));
}

function isCreditedTo({ credit, artistNames }: { credit: string; artistNames: string[] }) {
  if (artistNames.includes(credit)) return true;
  if ([LIVE, REMIX, INSTRUMENTAL, EDITION, CREDIT_EXTRA].some((extra) => extra.test(credit))) {
    return false;
  }
  const performers = readPerformers(credit);
  return artistNames.some((name) => performers.has(name));
}

function isSameSinging({
  requested,
  found,
  artistNames,
}: {
  requested: SungTitle;
  found: SungTitle;
  artistNames: string[];
}) {
  if (requested.song !== found.song) return false;
  // 再生履歴の曲名はカバーの表記が省かれることがある。逆に、カバーと分かっている曲へ原曲の動画は使わない
  if (requested.isCover && !found.isCover) return false;
  if (found.credit !== null && !isCreditedTo({ credit: found.credit, artistNames })) return false;
  if (requested.credit === null) return true;
  if (found.credit === null) return false;
  const [wanted, actual] = [requested.credit, found.credit].map(readPerformers);
  return wanted.size === actual.size && [...wanted].every((name) => actual.has(name));
}

type YoutubeVideo = { id: string; title: string; author: string };

function findMatchingVideos({ track, videos }: { track: ArtworkInput; videos: YoutubeVideo[] }) {
  const exact = videos.filter(
    ({ title, author }) =>
      isSameName(cleanArtistName(author), track.artist) &&
      isSameName(cleanTrackTitle({ title, artist: author }), track.title),
  );
  if (exact.length > 0) return exact;

  const trackArtist = readArtistNames(track.artist);
  const requested = readSungTitle({ title: track.title, artistNames: trackArtist });
  return videos.filter(({ title, author }) => {
    const channel = readArtistNames(author);
    if (!isSameArtist(channel, trackArtist)) return false;
    const artistNames = [...channel, ...trackArtist];
    return isSameSinging({ requested, found: readSungTitle({ title, artistNames }), artistNames });
  });
}

// 利用上限はキー全体にかかるので、曲ごとではなくプロセス全体で送信を止める
let youtubeRefusedUntil = 0;

async function lookupYoutubeArtwork(track: ArtworkInput) {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return null;
  // 調べられていない曲が「画像なし」として長く保存されないよう、送信を止めている間も例外にする
  if (Date.now() < youtubeRefusedUntil) throw new Error("YouTube search failed");
  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.search = new URLSearchParams({
    part: "snippet",
    type: "video",
    maxResults: "10",
    q: `${track.title} ${track.artist}`,
  }).toString();
  const options = {
    provider: "YouTube",
    headers: { "x-goog-api-key": apiKey },
    onHttpError: (status: number) => {
      if (status === 403 || status === 429) {
        youtubeRefusedUntil = Date.now() + YOUTUBE_REFUSAL_COOLDOWN_MS;
      }
    },
  };
  const { items } = await fetchJson({ ...options, url, schema: youtubeVideos });
  const videos = items.map(({ id, snippet }) => ({
    id: id.videoId,
    title: decodeYoutubeText(snippet.title),
    author: decodeYoutubeText(snippet.channelTitle),
  }));
  const videoIds = new Set(findMatchingVideos({ track, videos }).map(({ id }) => id));
  const [videoId] = videoIds;
  if (!videoId || videoIds.size !== 1) return null;
  // search.list は尺を返さない。候補が 1 本に決まってから別録音や短縮版を除く。
  if (track.durationMs !== null) {
    const details = new URL("https://www.googleapis.com/youtube/v3/videos");
    details.search = new URLSearchParams({
      part: "contentDetails",
      fields: "items(id,contentDetails/duration)",
      id: videoId,
    }).toString();
    const { items } = await fetchJson({
      ...options,
      url: details,
      schema: z.object({
        items: z.array(
          z.object({ id: z.string(), contentDetails: z.object({ duration: z.string() }) }),
        ),
      }),
    });
    const item = items.find((video) => video.id === videoId);
    const duration = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(
      item?.contentDetails.duration ?? "",
    );
    if (!duration) return null;
    const [, hours = "0", minutes = "0", seconds = "0"] = duration;
    const length = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
    if (!length || Math.abs(length * 1000 - track.durationMs) > VIDEO_DURATION_TOLERANCE_MS)
      return null;
  }
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

/**
 * 曲名とアーティスト名だけを外部の検索に送り、同じ録音と確かめられた画像の URL を返す。
 * 録音を Deezer の ID まで特定できたときだけ、日本語の曲名とアーティスト名も返す。
 * iTunes で見つけた画像には、その曲を購入できるページの URL も付ける。
 * どこにも一致が無ければ URL は null になる。障害で調べきれなかったときは、「画像なし」と取り違えないよう例外を投げる。
 */
export async function lookupTrackMetadata(
  track: ArtworkInput,
): Promise<{ url: string | null; localization?: TrackLocalization; itunesUrl?: string }> {
  const failures: unknown[] = [];
  let localization: TrackLocalization | undefined;
  const cleaned = { ...track, artist: cleanArtistName(track.artist) };
  const timedTrack =
    track.durationMs === null ? cleaned : { ...track, artist: artworkArtistName(track.artist) };
  let itunesUrl: string | undefined;
  for (const lookup of [
    async () => {
      const found = await lookupDeezer(cleaned);
      localization = found.localization;
      return found.url;
    },
    () => lookupNicoArtwork(cleaned),
    () => lookupMusicBrainzArtwork(timedTrack),
    // iTunes の画像には購入バッジの表示が伴うので、ジャケットの検索先の中では最後にする。
    // YouTube の検索枠は、ここまでで見つからない動画のために残す。
    async () => {
      if (process.env.MUSIC_ITUNES_LOOKUP !== "true") return null;
      const found = await lookupItunesArtwork(timedTrack);
      itunesUrl = found?.itunesUrl;
      return found?.url;
    },
    // API から取得した動画は閲覧者が表示を許可するまで使えないため、最後に探す。
    () => lookupYoutubeArtwork(cleaned),
  ]) {
    try {
      const url = await lookup();
      if (url) return { url, localization, ...(itunesUrl ? { itunesUrl } : {}) };
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw failures[0];
  return { url: null, localization };
}
