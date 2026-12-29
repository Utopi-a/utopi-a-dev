import { createHash } from "node:crypto";

type NamedTrack = { title: string; artist: string };

const LEADING_BRACKET = /^\s*(?:\[([^[\]]*)\]|［([^［］]*)］|【([^【】]*)】)/;
const VIDEO_LABELS = new Set([
  "mv",
  "m/v",
  "music video",
  "official mv",
  "official m/v",
  "official video",
  "official music video",
]);
const ARTIST_SEPARATOR = /\s+[/|｜–—-](?=\s)|\s*／/g;
const ORPHAN_CLOSING_BRACKET = /^\s*】/;
const TOPIC_CHANNEL_SUFFIX = /\s+-\s+Topic\s*$/;
const VISIBLE_CHARACTER = /[\p{L}\p{N}\p{P}\p{S}]/u;

export function normalizeName(name: string) {
  return name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

/** YouTube の自動生成チャンネル名に付く末尾の「 - Topic」を 1 回だけ外す。 */
export function cleanArtistName(artist: string): string {
  const name = artist.replace(TOPIC_CHANNEL_SUFFIX, "");
  return VISIBLE_CHARACTER.test(name) ? name : artist;
}

function removeTrailingArtist({ title, artist }: NamedTrack) {
  const artistNames = [artist, cleanArtistName(artist)].map(normalizeName);
  // アーティスト名自体が区切りの記号を含むことがあるので、すべての区切りを試す
  for (const { 0: separator, index } of title.matchAll(ARTIST_SEPARATOR)) {
    const rest = title.slice(index + separator.length);
    // 「【…】曲名／名義」の前半が欠けた題名は、閉じ括弧だけが先頭に残る
    const name = title.slice(0, index).replace(ORPHAN_CLOSING_BRACKET, "");
    if (artistNames.includes(normalizeName(rest)) && VISIBLE_CHARACTER.test(name)) return name;
  }
  return title;
}

function removeLeadingVideoLabels(title: string) {
  let name = title;
  for (;;) {
    const match = LEADING_BRACKET.exec(name);
    if (!match || !VIDEO_LABELS.has(normalizeName(match[1] ?? match[2] ?? match[3]))) return name;
    const rest = name.slice(match[0].length);
    if (!VISIBLE_CHARACTER.test(rest)) return name;
    name = rest;
  }
}

/**
 * 動画の題名に付く先頭の「[MV]」と末尾の「 / アーティスト名」だけを外す。
 * 末尾の名義を外せたときは、先頭に孤立した「】」も外す。
 * 「(Live)」「Remix」「cover」「feat.」は別の録音を表すので残す。
 */
export function cleanTrackTitle({ title, artist }: NamedTrack) {
  return removeLeadingVideoLabels(removeTrailingArtist({ title, artist })).trim();
}

function hashKey(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

/** 表示する曲名が同じなら、大文字小文字・全角半角・空白が違っても同じ値になる。 */
export function buildListenKeys({ title, artist }: NamedTrack) {
  const artistName = normalizeName(cleanArtistName(artist));
  return {
    artistKey: hashKey(artistName),
    trackKey: hashKey(`${artistName}\n${normalizeName(cleanTrackTitle({ title, artist }))}`),
  };
}
