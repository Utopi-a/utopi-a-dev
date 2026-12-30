const graphemes = new Intl.Segmenter("ja", { granularity: "grapheme" });
const words = new Intl.Segmenter("ja", { granularity: "word" });

// LINE Seed JP の全角を 1 とし、欧文は字幅を少し大きめに見積もる。
function advance(char: string) {
  if (/^[iljI .,:;!']$/.test(char)) return 0.35;
  if (/^[frt()/-]$/.test(char)) return 0.5;
  if (/^[W@]$/.test(char)) return 1.2;
  if (/^[mwM%]$/.test(char)) return 1.05;
  if (/^[A-Z#&]$/.test(char)) return 0.94;
  return /^[ -~]$/.test(char) ? 0.72 : 1;
}

const titleWidth = 990;
const minFontSize = 40;
const particles = new Set(
  "は が を に で と の へ も や か ね よ から まで より など だけ って ので のに には では とは でも".split(
    " ",
  ),
);

/** 値が大きいほど、その位置で行を分けたときに読みにくい。 */
function breakCosts({ chars }: { chars: string[] }) {
  const segments = Array.from(words.segment(chars.join("")));
  const starts = new Map(segments.map((part, index) => [part.index, index]));
  let offset = 0;
  return chars.map((next, i) => {
    const at = offset;
    offset += next.length;
    if (i === 0) return 0;
    const spaced = chars[i - 1] === " ";
    const prev = spaced ? chars[i - 2] : chars[i - 1];

    if (
      /^[\p{Pe}\p{Pf} 、。，．！？!?,.:;：；・ー〜～…々ゝゞヽヾぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ]/u.test(
        next,
      ) ||
      /^[\p{Ps}\p{Pi}]/u.test(prev)
    )
      return 100;
    if (/^[、。，．！？：；]/u.test(prev)) return 0;

    const index = starts.get(at);
    if (index === undefined) return 8;
    const nextWord = segments[index].segment;
    const prevWord = segments[index - (spaced ? 2 : 1)]?.segment ?? "";
    if (particles.has(nextWord) || /^[おご]$/u.test(prevWord)) return 4;
    if (/^[\p{Pe}\p{Pf}]/u.test(prev) || /^[\p{Ps}\p{Pi}]/u.test(next)) return 0.3;

    const latinPair = /^[!-~]/.test(prev) && /^[!-~]/.test(next);
    if (spaced) return latinPair ? 1.5 : 0.2;
    if (latinPair) return 5;
    if (particles.has(prevWord)) return /^\p{sc=Hiragana}/u.test(next) ? 0.8 : 0.3;
    // 中黒は前後をひと続きの語にするので、直後でも分けない。
    if (prev === "・") return 4;
    // 辞書が複合語を分けても、カタカナの連なり・数字と助数詞・語尾は一語として読まれる。
    if (/^[\p{sc=Katakana}ー]/u.test(prev) && /^\p{sc=Katakana}/u.test(next)) return 4;
    if (/^\d/.test(prev) || /^\p{sc=Hiragana}/u.test(next)) return 4;
    if (/^\p{sc=Hiragana}/u.test(prev)) return 1.2;
    return /^\p{sc=Han}/u.test(prev) && /^\p{sc=Han}/u.test(next) ? 2 : 1.5;
  });
}

export function layoutPostTitle({ title }: { title: string }) {
  const chars = Array.from(
    graphemes.segment(title.trim().replace(/\s+/g, " ")),
    (part) => part.segment,
  );
  if (!chars.length) return { lines: [""], fontSize: 104 };
  if (chars.length > 90) chars.splice(90, chars.length - 90, "…");
  const widths = [0];
  for (const char of chars) widths.push(widths[widths.length - 1] + advance(char));

  const width = widths[chars.length];
  const count = width <= 12 ? 1 : width <= 21 ? 2 : width <= 39 ? 3 : width <= 60 ? 4 : 5;
  const maxFontSize = Math.min(104, 288 / count);
  const goal = width / count;
  const fit = Math.max(goal, titleWidth / maxFontSize);
  const costs = breakCosts({ chars });

  // 各位置までを line 行で組む最小コストを求め、前の行の都合で後ろの行が崩れるのを防ぐ。
  let best = [{ cost: 0, breaks: [0], longest: 0 }];
  for (let line = 1; line <= count; line++) {
    const current: typeof best = [];
    for (let to = line; to <= chars.length; to++) {
      for (let from = line - 1; from < to; from++) {
        const previous = best[from];
        if (!previous) continue;
        const length = widths[to] - widths[from];
        // 一覧の小さな表示でも読めるよう、40px を下回る行は候補にしない。
        if (length > titleWidth / minFontSize) continue;
        // 字を大きく縮める行は、語中で折り返すより悪い。
        const shrink = Math.max(0, length / fit - 1);
        const cost = previous.cost + (length / goal - 1) ** 2 + 8 * shrink ** 2 + (costs[to] ?? 0);
        if (!current[to] || cost < current[to].cost)
          current[to] = {
            cost,
            breaks: [...previous.breaks, to],
            longest: Math.max(previous.longest, length),
          };
      }
    }
    best = current;
  }

  const { breaks, longest } = best[chars.length];
  const lines = breaks.slice(1).map((to, i) => chars.slice(breaks[i], to).join("").trim());
  return { lines, fontSize: Math.floor(Math.min(maxFontSize, titleWidth / longest)) };
}
