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
const SPACED_SEPARATOR = /\s+[/／|｜–—-](?=\s)/g;
const VISIBLE_CHARACTER = /[\p{L}\p{N}\p{P}\p{S}]/u;

export function normalizeName(name: string) {
  return name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

function removeTrailingArtist({ title, artist }: NamedTrack) {
  const artistName = normalizeName(artist);
  // アーティスト名自体が区切りの記号を含むことがあるので、すべての区切りを試す
  for (const { 0: separator, index } of title.matchAll(SPACED_SEPARATOR)) {
    const rest = title.slice(index + separator.length);
    const name = title.slice(0, index);
    if (normalizeName(rest) === artistName && VISIBLE_CHARACTER.test(name)) return name;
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
  const artistName = normalizeName(artist);
  return {
    artistKey: hashKey(artistName),
    trackKey: hashKey(`${artistName}\n${normalizeName(cleanTrackTitle({ title, artist }))}`),
  };
}
