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

export function layoutPostTitle({ title }: { title: string }) {
  const chars = Array.from(
    graphemes.segment(title.trim().replace(/\s+/g, " ")),
    (part) => part.segment,
  );
  if (chars.length > 90) chars.splice(90, chars.length - 90, "…");
  const boundaries = new Set(Array.from(words.segment(chars.join("")), (word) => word.index));
  const widths = [0];
  const offsets = [0];
  for (const char of chars) {
    widths.push(widths[widths.length - 1] + advance(char));
    offsets.push(offsets[offsets.length - 1] + char.length);
  }

  const width = widths[chars.length];
  const count = width <= 12 ? 1 : width <= 21 ? 2 : width <= 39 ? 3 : width <= 60 ? 4 : 5;
  const lines: string[] = [];
  let from = 0;
  let longest = 0;
  for (let remaining = count; remaining > 0; remaining--) {
    const goal = (width - widths[from]) / remaining;
    let to = chars.length;
    let best = Infinity;
    // 均等な行長に近い語の境目を選ぶ。長い英単語だけのときも文字単位で折り返せる。
    for (let i = from + 1; remaining > 1 && i <= chars.length - remaining + 1; i++) {
      const next = chars[i];
      const gap = widths[i] - widths[from] - goal;
      let score = Math.abs(gap);
      if (!boundaries.has(offsets[i])) score += 4;
      if (/[、。！？]/u.test(chars[i - 1])) score -= 3;
      if (/[っッ]/u.test(chars[i - 1])) score += 3;
      if (
        /^[\p{Pe}\p{Pf}、。，．！？ー…ぁぃぅぇぉゃゅょっァィゥェォャュョッをはがにでとのへもたて]/u.test(
          next,
        ) ||
        /^[\p{Ps}\p{Pi}]/u.test(chars[i - 1])
      )
        score += 6;
      if (score <= best) {
        best = score;
        to = i;
      }
    }
    lines.push(chars.slice(from, to).join("").trim());
    longest = Math.max(longest, widths[to] - widths[from]);
    from = to;
  }
  return { lines, fontSize: Math.floor(Math.min(104, 990 / longest, 288 / count)) };
}
