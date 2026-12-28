import { normalizeName } from "@/features/music/track-identity";

const BRACKETED = /\(([^()]*)\)|\[([^[\]]*)\]|【([^【】]*)】/g;
const COVER_LABEL =
  /^(?:cover|covered|cover ver\.?|cover version|カバー|カヴァー|歌ってみた)$|^cover(?:ed)? by \S/;
const SEPARATED_COVER = /^(.+?) (?:[/|–—-] |[/] \S+ )cover$/;
const NAME_CHARACTER = /[\p{L}\p{N}]/u;

/**
 * 曲名の表記だけで、はっきりカバーと分かるか。原曲は推測しない。
 * 「Take Cover」のような曲名と見分けられない、区切りも括弧も無い末尾の cover は false にする。
 */
export function hasCoverLabel(title: string) {
  const text = normalizeName(title);
  let isLabeled = false;
  const name = text.replace(BRACKETED, (bracket, round, square, corner) => {
    if (!COVER_LABEL.test((round ?? square ?? corner).trim())) return bracket;
    isLabeled = true;
    return "";
  });
  return NAME_CHARACTER.test(isLabeled ? name : (SEPARATED_COVER.exec(text)?.[1] ?? ""));
}
