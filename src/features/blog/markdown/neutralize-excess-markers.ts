import type { Nodes } from "mdast";

/** 1 行に重ねられる引用とリストの数。 */
const MAX_CONTAINERS_PER_LINE = 50;
/** これより右にある引用とリストの記号は入れ子を作らない。 */
const MAX_CONTAINER_COLUMN = 100;
/** 空行で区切った 1 かたまりに書ける、強調・打ち消し・リンクの記号の数。 */
const MAX_INLINE_MARKERS = 4_000;
/** 角括弧の入れ子。画像の代替テキストは入れ子にでき、深いと少ない文字数でも処理が長引く。 */
const MAX_BRACKET_DEPTH = 50;

const MARKERS = "[]*_~!>-+.)";
/** 本文に現れない Unicode の非文字。記号と 1 対 1 で置き換えるので、位置がずれない。 */
const FIRST_PLACEHOLDER = 0xfdd0;
const PLACEHOLDERS = /[\ufdd0-\ufdda]/g;

/**
 * micromark は、閉じない角括弧や深い引用が数万個続くと、数分かかるか stack を使い切る。
 * 常識的な量を超えた記号だけを別の文字にして parse し、`restore` で元の文字へ戻す。
 * コードの中では記号に意味が無いので、置き換えても表示は変わらない。
 */
export function neutralizeExcessMarkers({ body }: { body: string }): {
  source: string;
  restore: (node: Nodes) => void;
} {
  const source = body
    .split(/((?:\r?\n|^)[>\t ]*(?=\r?\n))/)
    .map((chunk) => {
      const count = chunk.match(/[[\]*_~]/g)?.length ?? 0;
      return count > MAX_INLINE_MARKERS
        ? chunk.replace(/[[\]*_~]/g, toPlaceholder)
        : neutralizeBrackets(chunk);
    })
    .join("")
    .replace(/^(?:[\t ]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[\t ]|$)))+/gm, neutralizeContainers);
  if (source === body) return { source, restore: () => {} };
  return { source, restore: restoreMarkers };
}

function neutralizeBrackets(chunk: string) {
  let depth = 0;
  const lastClose = chunk.lastIndexOf("]");
  return chunk.replace(/[[\]]/g, (bracket, offset: number) => {
    // 閉じる角括弧がない長い段落では、脚注の書きかけ一つでも解析時間が文字数の二乗に比例する。
    if (offset > lastClose && chunk.length - offset > 4000 && chunk[offset - 1] !== "\\") {
      return toPlaceholder(bracket);
    }
    if (bracket === "[") depth += 1;
    const isExcess = depth > MAX_BRACKET_DEPTH;
    if (bracket === "]" && depth > 0) depth -= 1;
    return isExcess ? toPlaceholder(bracket) : bracket;
  });
}

function neutralizeContainers(prefix: string) {
  let count = 0;
  return prefix.replace(/[>\-+*.)]/g, (marker, column: number) => {
    count += 1;
    return count > MAX_CONTAINERS_PER_LINE || column > MAX_CONTAINER_COLUMN
      ? toPlaceholder(marker)
      : marker;
  });
}

function toPlaceholder(marker: string) {
  return String.fromCharCode(FIRST_PLACEHOLDER + MARKERS.indexOf(marker));
}

function restoreMarkers(node: Nodes) {
  for (const [key, value] of Object.entries(node)) {
    if (typeof value !== "string") continue;
    const restored = value.replace(
      PLACEHOLDERS,
      (placeholder) => MARKERS[placeholder.charCodeAt(0) - FIRST_PLACEHOLDER],
    );
    if (restored !== value) Object.assign(node, { [key]: restored });
  }
}
