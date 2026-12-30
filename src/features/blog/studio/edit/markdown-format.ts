import type { Definition, Nodes } from "mdast";
import { visit } from "unist-util-visit";
import { getSource, parseMarkdown } from "@/features/blog/markdown/parse-markdown";

type HeadingFormat = "h2" | "h3" | "h4" | "h5" | "h6";
type ListFormat = "bullet" | "numbered" | "task";
type EmphasisFormat = "bold" | "italic" | "strike";
type SpanFormat = "code" | "math";
type FencedFormat = "fence" | "mathBlock";

export type MarkdownFormat =
  | EmphasisFormat
  | SpanFormat
  | HeadingFormat
  | ListFormat
  | "quote"
  | FencedFormat
  | "rule"
  | "break"
  | "link"
  | "image"
  | "reference";

export type Target = { value: string; start: number; end: number };
type Range = { from: number; to: number };
/** from と to は変更前の本文、selectStart と selectEnd は変更後の本文での位置。 */
export type MarkdownEdit = Range & { text: string; selectStart: number; selectEnd: number };

const EMPTY_URL = "https://";

const EMPHASIS = {
  bold: { marker: "**", placeholder: "太字", nodeType: "strong" },
  italic: { marker: "*", placeholder: "斜体", nodeType: "emphasis" },
  strike: { marker: "~~", placeholder: "打ち消し", nodeType: "delete" },
} as const;

const SPAN = {
  code: { char: "`", placeholder: "コード", block: "fence", nodeType: "inlineCode" },
  math: { char: "$", placeholder: "数式", block: "mathBlock", nodeType: "inlineMath" },
} as const;

const FENCED = {
  fence: { char: "`", minLength: 3, language: "text", placeholder: "コード", nodeType: "code" },
  mathBlock: { char: "$", minLength: 2, language: "", placeholder: "数式", nodeType: "math" },
} as const;

/** 改行は LF を前提にする。 */
export function formatMarkdown({
  value,
  start,
  end,
  format,
}: Target & { format: MarkdownFormat }): MarkdownEdit {
  const target = { value, start, end };
  switch (format) {
    case "bold":
    case "italic":
    case "strike":
      return formatEmphasis({ target, format });
    case "code":
    case "math":
      return formatSpan({ target, format });
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6":
    case "bullet":
    case "numbered":
    case "task":
      return formatLines({ target, format });
    case "quote":
      return formatQuote({ target });
    case "fence":
    case "mathBlock":
      return formatFenced({ target, format });
    case "rule":
      return insertRule({ target });
    case "break":
      return insertBreak({ target });
    case "link":
    case "image":
    case "reference":
      return formatLink({ target, format });
  }
}

function makeEdit({
  from,
  to,
  text,
  select = { from: 0, to: text.length },
}: Range & { text: string; select?: Range }): MarkdownEdit {
  return { from, to, text, selectStart: from + select.from, selectEnd: from + select.to };
}

const BLOCK_PREFIX =
  /^(?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)|#{1,6}(?=[ \t]|$)))*[ \t]*(?:\[[ xX]\][ \t]+)?/;

function findContentRanges({ value, start, end }: Target): Range[] {
  const ranges: Range[] = [];
  for (let lineStart = findLineStart({ value, at: start }); lineStart <= end; ) {
    const lineEnd = findLineEnd({ value, at: lineStart });
    const prefix = BLOCK_PREFIX.exec(value.slice(lineStart, lineEnd))?.[0].length ?? 0;
    const range = trimRange({
      value,
      from: Math.max(start, lineStart + prefix),
      to: Math.min(end, lineEnd),
    });
    if (range.from < range.to) ranges.push(range);
    lineStart = lineEnd + 1;
  }
  return ranges;
}

function trimRange({ value, from, to }: Range & { value: string }): Range {
  const text = value.slice(from, Math.max(from, to));
  const trimmed = text.trim();
  const trimmedFrom = from + text.indexOf(trimmed);
  return { from: trimmedFrom, to: trimmedFrom + trimmed.length };
}

/** 改行だけを選んでいるときに、次の行へ文字を入れない。 */
function findCaret({ value, start, end }: Target) {
  return value.slice(start, end).includes("\n") ? start : end;
}

function countRunBefore({ value, at, char }: { value: string; at: number; char: string }) {
  let count = 0;
  while (value[at - count - 1] === char) count += 1;
  return count;
}

function countRunAfter({ value, at, char }: { value: string; at: number; char: string }) {
  let count = 0;
  while (value[at + count] === char) count += 1;
  return count;
}

/** `***` は太字と斜体の両方、`**` は太字だけとして数える。 */
function hasEmphasis({ run, marker }: { run: number; marker: string }) {
  return marker === "*" ? run % 2 === 1 : run >= marker.length;
}

function emphasisRanges({ target, type }: { target: Target; type: Nodes["type"] }) {
  const { value } = target;
  let plain: Range | undefined;
  const markers = new Map<number, number>();
  const cells = new Map<number, Range[]>();
  visit(parseMarkdown({ body: value }), (node, _, parent) => {
    if (!node.position) return;
    const { start, end } = node.position;
    if (node.type === type && start.offset !== undefined && end.offset !== undefined)
      markers.set(start.offset, end.offset);
    if (
      (node.type === "text" || (node.type === "thematicBreak" && target.start === target.end)) &&
      parent?.type !== "link" &&
      start.offset !== undefined &&
      end.offset !== undefined &&
      start.offset <= target.start &&
      target.end <= end.offset
    ) {
      plain = { from: start.offset, to: end.offset };
    }
    if (node.type !== "table") return;
    // 区切り行とセル間の縦棒は書式の対象から外す。
    const header = node.children[0]?.position?.start.offset;
    if (header !== undefined) cells.set(findLineEnd({ value, at: header }) + 1, []);
    for (const row of node.children) {
      const start = row.position?.start.offset;
      if (start === undefined) continue;
      const spans: Range[] = [];
      cells.set(findLineStart({ value, at: start }), spans);
      for (const cell of row.children) {
        const from = cell.children[0]?.position?.start.offset;
        const to = cell.children.at(-1)?.position?.end.offset;
        if (from !== undefined && to !== undefined) spans.push({ from, to });
      }
    }
  });
  const ranges = findContentRanges(target).flatMap((range) => {
    if (!cells.size) return [range];
    const spans = cells.get(findLineStart({ value, at: range.from }));
    return spans
      ? spans
          .map((cell) => ({
            from: Math.max(cell.from, range.from),
            to: Math.min(cell.to, range.to),
          }))
          .filter((cell) => cell.to > cell.from)
      : [range];
  });
  return { markers, ranges, plain };
}

function formatEmphasis({ target, format }: { target: Target; format: EmphasisFormat }) {
  const { value } = target;
  const { marker, placeholder, nodeType } = EMPHASIS[format];
  const size = marker.length;
  const { markers, ranges, plain } = emphasisRanges({ target, type: nodeType });
  const caret = findCaret(target);
  const around = ranges.length === 0 ? { from: caret, to: caret } : ranges[0];
  if (ranges.length <= 1) {
    const enclosing = [...markers].findLast(([from, to]) =>
      around.from === around.to
        ? from < around.from && around.to < to
        : from <= around.from && around.to <= to,
    );
    if (enclosing)
      return unwrap({
        value,
        range: around,
        enclosing: { from: enclosing[0], to: enclosing[1] },
        size,
      });
  }

  if (
    ranges.length > 0 &&
    ranges.every(
      ({ from, to }) =>
        markers.get(from) === to ||
        (format === "bold" &&
          markers.get(from + 1) === to - 1 &&
          /^(?:\*{3}|_{3})/.test(value.slice(from, from + 3)) &&
          value.slice(from, from + 3) === value.slice(to - 3, to)),
    )
  ) {
    return replaceRanges({
      value,
      ranges,
      replace: ({ from, to }) => value.slice(from + size, to - size),
    });
  }
  const outerRun = Math.min(
    countRunBefore({ value, at: around.from, char: marker[0] }),
    countRunAfter({ value, at: around.to, char: marker[0] }),
  );
  // 約物に接する強調記号は普通の文字になる。数式や URL の記号は外さない。
  if (
    plain &&
    plain.from <= around.from - size &&
    around.to + size <= plain.to &&
    hasEmphasis({ run: outerRun, marker })
  ) {
    const text = value.slice(around.from, around.to);
    return makeEdit({ from: around.from - size, to: around.to + size, text });
  }
  if (ranges.length === 0) {
    return insertInline({ value, at: caret, marker, placeholder });
  }

  const pieces = ranges.map((range) => {
    const { from, to, lead, tail } = fitEmphasis({ value, range });
    let inner = "";
    let cursor = from;
    for (let i = from; i < to; i++) {
      const end = markers.get(i);
      if (end === undefined || end > to) continue;
      inner += value.slice(cursor, i) + value.slice(i + size, end - size);
      cursor = end;
      i = end - 1;
    }
    inner += value.slice(cursor, to);
    return { from, to, open: `${lead}${marker}`, inner, close: `${marker}${tail}` };
  });
  if (pieces.length === 1) {
    const [{ from, to, open, inner, close }] = pieces;
    const select = { from: open.length, to: open.length + inner.length };
    return makeEdit({ from, to, text: `${open}${inner}${close}`, select });
  }
  return replaceRanges({
    value,
    ranges: pieces,
    replace: ({ open, inner, close }) => `${open}${inner}${close}`,
  });
}

function findEnclosing({
  value,
  range,
  type,
}: {
  value: string;
  range: Range;
  type: Nodes["type"];
}): Range | null {
  const { from, to } = range;
  for (const node of findNodes({ value, type }).reverse()) {
    const nodeFrom = node.position?.start.offset ?? 0;
    const nodeTo = node.position?.end.offset ?? 0;
    const isInside =
      from === to ? nodeFrom < from && to < nodeTo : nodeFrom <= from && to <= nodeTo;
    if (isInside) return { from: nodeFrom, to: nodeTo };
  }
  return null;
}

function unwrap({
  value,
  range,
  enclosing: { from, to },
  size,
}: {
  value: string;
  range: Range;
  enclosing: Range;
  size: number;
}) {
  const text = value.slice(from + size, to - size);
  const shift = (at: number) => Math.min(Math.max(at - from - size, 0), text.length);
  return makeEdit({ from, to, text, select: { from: shift(range.from), to: shift(range.to) } });
}

function replaceRanges<Item extends Range>({
  value,
  ranges,
  replace,
}: {
  value: string;
  ranges: Item[];
  replace: (range: Item) => string;
}) {
  const from = ranges[0].from;
  let text = "";
  let at = from;
  for (const range of ranges) {
    text += value.slice(at, range.from) + replace(range);
    at = range.to;
  }
  return makeEdit({ from, to: at, text });
}

function insertInline({
  value,
  at,
  marker,
  placeholder,
}: {
  value: string;
  at: number;
  marker: string;
  placeholder: string;
}) {
  // 同じ記号が隣にあると 1 つの長い記号とみなされる
  const lead = value[at - 1] === marker[0] ? " " : "";
  const tail = value[at] === marker[0] ? " " : "";
  const from = lead.length + marker.length;
  return makeEdit({
    from: at,
    to: at,
    text: `${lead}${marker}${placeholder}${marker}${tail}`,
    select: { from, to: from + placeholder.length },
  });
}

const PUNCTUATION = /[\p{P}\p{S}]/u;
const OPENING_OR_CLOSING_SYNTAX = /[`[\]()!$\\<>#&:]/;

/**
 * CommonMark では「は**「重要」**です」のように、記号の内側が約物で外側が文字だと強調にならない。
 * 端の約物を外に出し、Markdown の記号で外に出せないときは空白を挟む。
 */
function fitEmphasis({
  value,
  range,
}: {
  value: string;
  range: Range;
}): Range & { lead: string; tail: string } {
  const isBlocked = ({ inside, outside }: { inside: string; outside: string | undefined }) =>
    PUNCTUATION.test(inside) &&
    !/[*_~]/.test(inside) &&
    outside !== undefined &&
    !/\s/.test(outside) &&
    !PUNCTUATION.test(outside);
  const blocksStart = isBlocked({ inside: value[range.from], outside: value[range.from - 1] });
  const blocksEnd = isBlocked({ inside: value[range.to - 1], outside: value[range.to] });
  const movesStart = blocksStart && !OPENING_OR_CLOSING_SYNTAX.test(value[range.from]);
  const movesEnd = blocksEnd && !OPENING_OR_CLOSING_SYNTAX.test(value[range.to - 1]);
  const moved = trimRange({
    value,
    from: range.from + (movesStart ? 1 : 0),
    to: range.to - (movesEnd ? 1 : 0),
  });
  if (moved.from >= moved.to) {
    return { ...range, lead: blocksStart ? " " : "", tail: blocksEnd ? " " : "" };
  }
  return {
    ...moved,
    lead: blocksStart && !movesStart ? " " : "",
    tail: blocksEnd && !movesEnd ? " " : "",
  };
}

function findLongestRun({ text, char }: { text: string; char: string }) {
  let longest = 0;
  for (let at = 0; at < text.length; at += 1) {
    const run = countRunAfter({ value: text, at, char });
    longest = Math.max(longest, run);
    at += run;
  }
  return longest;
}

function formatSpan({ target, format }: { target: Target; format: SpanFormat }) {
  const { value } = target;
  const { char, placeholder, block, nodeType } = SPAN[format];
  const ranges = findContentRanges(target);
  if (ranges.length > 1) return formatFenced({ target, format: block });
  const caret = findCaret(target);
  const range = ranges[0] ?? { from: caret, to: caret };
  const enclosing = findEnclosing({ value, range, type: nodeType });
  if (enclosing) {
    const run = countRunAfter({ value, at: enclosing.from, char });
    const inner = value.slice(enclosing.from + run, enclosing.to - run);
    const isPadded = /^ [\s\S]*\S[\s\S]* $/.test(inner);
    return unwrap({ value, range, enclosing, size: run + (isPadded ? 1 : 0) });
  }
  if (ranges.length === 0) {
    const run = countRunBefore({ value, at: caret, char });
    if (run === 1 && countRunAfter({ value, at: caret, char }) === 1) {
      return makeEdit({ from: caret - 1, to: caret + 1, text: "" });
    }
    return insertInline({ value, at: caret, marker: char, placeholder });
  }

  const [{ from, to }] = ranges;
  const text = value.slice(from, to);
  const longestRun = findLongestRun({ text, char });
  const pad = text.startsWith(char) || text.endsWith(char) ? 1 : 0;
  // `$x$5` は金額の表記と区別できないが、`$$x$$5` は数式になる
  const needsDouble = format === "math" && /\d/.test(value[to] ?? "");
  const marker = char.repeat(Math.max(longestRun + 1, needsDouble ? 2 : 1));
  const open = `${value[from - 1] === char ? " " : ""}${marker}${" ".repeat(pad)}`;
  const close = `${" ".repeat(pad)}${marker}${value[to] === char ? " " : ""}`;
  return makeEdit({
    from,
    to,
    text: `${open}${text}${close}`,
    select: { from: open.length, to: open.length + text.length },
  });
}

type Line = { quote: string; indent: string; marker: string; content: string };

const LINE =
  /^((?:[ \t]*>[ \t]?)*)([ \t]*)(#{1,6}(?:[ \t]+|$)|(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)(?:\[[ xX]\](?:[ \t]+|$))?)?([\s\S]*)$/;

function parseLine(source: string): Line {
  const [, quote = "", indent = "", marker = "", content = ""] = LINE.exec(source) ?? [];
  return { quote, indent, marker, content };
}

function printLine({ quote, indent, marker, content }: Line) {
  return `${quote}${indent}${marker}${content}`;
}

function getLineFormat({ marker }: Line): "plain" | `h${number}` | ListFormat {
  if (marker === "") return "plain";
  if (marker.startsWith("#")) return `h${marker.trimEnd().length}`;
  if (marker.includes("[")) return "task";
  return /^\d/.test(marker) ? "numbered" : "bullet";
}

function getBlock(line: Line): "blank" | "plain" | "heading" | "list" {
  if (line.marker === "" && line.content.trim() === "") return "blank";
  const format = getLineFormat(line);
  if (format === "plain") return "plain";
  return isListFormat(format) ? "list" : "heading";
}

function isListFormat(format: string): format is ListFormat {
  return format === "bullet" || format === "numbered" || format === "task";
}

function getQuoteDepth({ quote }: Line) {
  return quote.split(">").length - 1;
}

function getWidth(indent: string) {
  return indent.replaceAll("\t", "    ").length;
}

/** 項目の本文が始まる桁。タスクの `[ ]` は本文に含まれる。 */
function getContentColumn({ indent, marker }: Pick<Line, "indent" | "marker">) {
  return getWidth(indent) + (/^\S+/.exec(marker)?.[0].length ?? 0) + 1;
}

function findLineStart({ value, at }: { value: string; at: number }) {
  return at === 0 ? 0 : value.lastIndexOf("\n", at - 1) + 1;
}

function findLineEnd({ value, at }: { value: string; at: number }) {
  const lineEnd = value.indexOf("\n", at);
  return lineEnd === -1 ? value.length : lineEnd;
}

function findLines({ value, start, end }: Target): Range {
  // 行末の改行まで選んだときに、次の行を巻き込まない
  const last = end > start && value[end - 1] === "\n" ? end - 1 : end;
  return { from: findLineStart({ value, at: start }), to: findLineEnd({ value, at: last }) };
}

function findFilledLines({
  target,
  isFilled,
}: {
  target: Target;
  isFilled: (source: string) => boolean;
}): Range & { sources: string[]; isEmpty: boolean } {
  const { from, to } = findLines(target);
  const sources = target.value.slice(from, to).split("\n");
  const first = sources.findIndex(isFilled);
  if (first === -1) {
    return { from, to: from + sources[0].length, sources: [sources[0]], isEmpty: true };
  }
  const last = sources.findLastIndex(isFilled);
  const skipped = sources.slice(0, first).reduce((sum, source) => sum + source.length + 1, 0);
  const filled = sources.slice(first, last + 1);
  const filledFrom = from + skipped;
  return {
    from: filledFrom,
    to: filledFrom + filled.join("\n").length,
    sources: filled,
    isEmpty: false,
  };
}

function getNeighbors({ value, from, to }: Range & { value: string }) {
  return {
    previous:
      from === 0 ? null : parseLine(value.slice(findLineStart({ value, at: from - 1 }), from - 1)),
    next:
      to === value.length
        ? null
        : parseLine(value.slice(to + 1, findLineEnd({ value, at: to + 1 }))),
  };
}

function formatLines({
  target,
  format,
}: {
  target: Target;
  format: HeadingFormat | ListFormat;
}): MarkdownEdit {
  const { from, to, sources, isEmpty } = findFilledLines({
    target,
    isFilled: (source) => getBlock(parseLine(source)) !== "blank",
  });
  const lines = sources.map(parseLine);
  if (isEmpty) lines[0].content = isListFormat(format) ? "項目" : "見出し";
  const isTarget = lines.map(
    (line, index) =>
      getBlock(line) !== "blank" &&
      !(isListFormat(format) && isContinuation({ line, previous: lines[index - 1] })),
  );
  const isOn = lines.every((line, index) => !isTarget[index] || getLineFormat(line) === format);
  const neighbors = getNeighbors({ value: target.value, from, to });
  const mark = isListFormat(format)
    ? createListMarker({ format, previous: neighbors.previous })
    : (line: Line) => ({ ...line, marker: `${"#".repeat(Number(format[1]))} ` });
  const formatted = lines.map((line, index) => {
    if (!isTarget[index]) return line;
    return isOn ? { ...line, marker: "" } : mark(line);
  });

  const needsBlank = ({ index, neighbor }: { index: number; neighbor: Line | null }) => {
    if (!neighbor || getQuoteDepth(neighbor) !== getQuoteDepth(formatted[index])) return false;
    const before = isEmpty ? "blank" : getBlock(lines[index]);
    const after = getBlock(formatted[index]);
    const other = getBlock(neighbor);
    if (other === "blank" || other === "heading" || after === "heading") return false;
    return before !== after && after !== other;
  };
  return replaceLines({
    target,
    from,
    to,
    sources,
    formatted: formatted.map((line) => ({ text: printLine(line), content: line.content })),
    isPlaceholder: isEmpty,
    lead: needsBlank({ index: 0, neighbor: neighbors.previous })
      ? `${formatted[0].quote.trimEnd()}\n`
      : "",
    tail: needsBlank({ index: lines.length - 1, neighbor: neighbors.next })
      ? `\n${formatted[lines.length - 1].quote.trimEnd()}`
      : "",
  });
}

function isContinuation({ line, previous }: { line: Line; previous: Line | undefined }) {
  return (
    previous !== undefined &&
    line.marker === "" &&
    getWidth(line.indent) >= 2 &&
    (getBlock(previous) === "list" || getWidth(previous.indent) >= getWidth(line.indent)) &&
    getBlock(previous) !== "blank"
  );
}

/** 番号は入れ子ごとに振り、記号の幅が変わっても入れ子が崩れないよう字下げを補う。 */
function createListMarker({ format, previous }: { format: ListFormat; previous: Line | null }) {
  const levels: { width: number; minWidth: number; contentColumn: number; count: number }[] = [];
  return (line: Line): Line => {
    const width = getWidth(line.indent);
    while (levels.length > 1 && levels[levels.length - 1].width > width) levels.pop();
    let level = levels.at(-1);
    if (!level || width >= level.width + 2) {
      const follows =
        !level &&
        previous !== null &&
        getLineFormat(previous) === "numbered" &&
        previous.indent === line.indent &&
        getQuoteDepth(previous) === getQuoteDepth(line);
      const count = follows ? Number.parseInt(previous.marker, 10) : 0;
      level = { width, minWidth: level?.contentColumn ?? 0, contentColumn: 0, count };
      levels.push(level);
    }
    level.count += 1;
    const indent = line.indent + " ".repeat(Math.max(0, level.minWidth - width));
    const keepsMarker = format === "task" && getLineFormat(line) === "task";
    const marker = keepsMarker
      ? line.marker
      : { bullet: "- ", task: "- [ ] ", numbered: `${level.count}. ` }[format];
    level.contentColumn = getContentColumn({ indent, marker });
    return { ...line, indent, marker };
  };
}

function formatQuote({ target }: { target: Target }): MarkdownEdit {
  const { from, to, sources, isEmpty } = findFilledLines({
    target,
    isFilled: (source) => source.trim() !== "",
  });
  if (isEmpty) sources[0] += "引用";
  const filled = sources.filter((source) => source.trim() !== "");
  const isOn = filled.every((source) => parseLine(source).quote !== "");
  const indent = findCommonIndent(filled);
  const formatted = sources.map((source) => {
    if (isOn) return source.replace(/>[ \t]?/, "");
    return source.trim() === "" ? `${indent}>` : `${indent}> ${source.slice(indent.length)}`;
  });

  const neighbors = getNeighbors({ value: target.value, from, to });
  const separate = ({ source, neighbor }: { source: string; neighbor: Line | null }) => {
    if (!neighbor || (getBlock(neighbor) === "blank" && neighbor.quote === "")) return null;
    const line = parseLine(source);
    const depth = getQuoteDepth(line);
    const neighborDepth = getQuoteDepth(neighbor);
    if (depth === neighborDepth) return null;
    return (depth < neighborDepth ? line : neighbor).quote.trimEnd();
  };
  const lead = separate({ source: formatted[0], neighbor: neighbors.previous });
  const tail = separate({ source: formatted[formatted.length - 1], neighbor: neighbors.next });
  return replaceLines({
    target,
    from,
    to,
    sources: isEmpty ? [""] : sources,
    formatted: formatted.map((text) => ({
      text,
      content: isEmpty ? "引用" : parseLine(text).content,
    })),
    isPlaceholder: isEmpty,
    lead: lead === null ? "" : `${lead}\n`,
    tail: tail === null ? "" : `\n${tail}`,
  });
}

function findCommonIndent(sources: string[]) {
  const indents = sources.map((source) => /^[ \t]*/.exec(source)?.[0] ?? "");
  let common = indents[0] ?? "";
  while (!indents.every((indent) => indent.startsWith(common))) common = common.slice(0, -1);
  return common;
}

function replaceLines({
  target,
  from,
  to,
  sources,
  formatted,
  isPlaceholder,
  lead,
  tail,
}: Range & {
  target: Target;
  sources: string[];
  formatted: { text: string; content: string }[];
  isPlaceholder: boolean;
  lead: string;
  tail: string;
}) {
  const body = formatted.map(({ text }) => text).join("\n");
  const text = `${lead}${body}${tail}`;
  const bodyEnd = lead.length + body.length;
  const [{ text: firstText, content }] = formatted;
  let select = { from: lead.length, to: bodyEnd };
  if (isPlaceholder) {
    select = { from: bodyEnd - content.length, to: bodyEnd };
  } else if (target.start === target.end) {
    const fromLineEnd = sources[0].length - (target.start - from);
    const column = firstText.length - Math.min(fromLineEnd, content.length);
    select = { from: lead.length + column, to: lead.length + column };
  }
  return makeEdit({ from, to, text, select });
}

/** リストの項目の中では、字下げを保たないとリストが途切れる。 */
function isInsideListItem({ value, from, line }: { value: string; from: number; line: Line }) {
  const width = getWidth(line.indent);
  if (width === 0) return false;
  for (const source of value.slice(0, from).split("\n").slice(0, -1).reverse()) {
    const above = parseLine(source);
    if (getBlock(above) === "blank") continue;
    if (getQuoteDepth(above) !== getQuoteDepth(line)) return false;
    if (getBlock(above) === "list" && getContentColumn(above) <= width) return true;
    if (getBlock(above) !== "list" && above.indent === "") return false;
  }
  return false;
}

function getContainerPrefix({ value, from, line }: { value: string; from: number; line: Line }) {
  return `${line.quote}${isInsideListItem({ value, from, line }) ? line.indent : ""}`;
}

function placeBlock({
  value,
  from,
  to,
  block,
  prefix,
}: Range & { value: string; block: string; prefix: string }) {
  const blank = prefix.trimEnd();
  const before = value.slice(0, from);
  const after = value.slice(to);
  const isBlankLine = (source: string) => /^[ \t>]*$/.test(source);
  let lead = "";
  if (before !== "" && !before.endsWith("\n")) lead = `\n${blank}\n`;
  else if (before !== "" && !isBlankLine(before.slice(0, -1).split("\n").at(-1) ?? "")) {
    lead = `${blank}\n`;
  }
  let tail = "";
  if (after === "") tail = "\n";
  else if (!after.startsWith("\n")) tail = `\n${blank}\n`;
  else if (!isBlankLine(after.slice(1).split("\n", 1)[0])) tail = `\n${blank}`;
  return { text: `${lead}${block}${tail}`, blockStart: lead.length };
}

function findInsertion({ value, start, end }: Target): Range & { prefix: string } {
  const { from, to } = findLines({ value, start, end });
  const lineStart = findLineStart({ value, at: to });
  const line = parseLine(value.slice(lineStart, to));
  const prefix = getContainerPrefix({ value, from: lineStart, line });
  if (getBlock(line) === "blank") return { from: lineStart, to, prefix };
  const at = start === end && start === from ? from : to;
  return { from: at, to: at, prefix };
}

function insertRule({ target }: { target: Target }) {
  const { from, to, prefix } = findInsertion(target);
  const { text } = placeBlock({ value: target.value, from, to, block: `${prefix}---`, prefix });
  const caret = text.length + (target.value[to] === "\n" ? 1 : 0);
  return makeEdit({ from, to, text, select: { from: caret, to: caret } });
}

function formatFenced({ target, format }: { target: Target; format: FencedFormat }) {
  const { value } = target;
  const { char, minLength, language, placeholder } = FENCED[format];
  const removed = removeFence({ target, format });
  if (removed) return removed;

  const filled = findFilledLines({ target, isFilled: (source) => source.trim() !== "" });
  const isInserting = filled.isEmpty || target.start === target.end;
  const { from, to, prefix } = isInserting ? findInsertion(target) : findFencedLines();
  const contents = isInserting
    ? [placeholder]
    : filled.sources.map((source) => stripPrefix({ source, prefix }));
  const longestRun = findLongestRun({ text: contents.join("\n"), char });
  const marker = char.repeat(Math.max(minLength, longestRun + 1));
  const body = contents.map((content) => `${prefix}${content}`).join("\n");
  const opening = `${prefix}${marker}${language}`;
  const { text, blockStart } = placeBlock({
    value,
    from,
    to,
    block: `${opening}\n${body}\n${prefix}${marker}`,
    prefix,
  });
  const openingEnd = blockStart + opening.length;
  const select = language
    ? { from: openingEnd - language.length, to: openingEnd }
    : { from: openingEnd + 1 + prefix.length, to: openingEnd + 1 + body.length };
  return makeEdit({ from, to, text, select });

  function findFencedLines() {
    const lines = filled.sources.filter((source) => source.trim() !== "").map(parseLine);
    const [first] = lines;
    const isSameQuote = lines.every((line) => getQuoteDepth(line) === getQuoteDepth(first));
    const line = {
      quote: isSameQuote ? first.quote : "",
      indent: findCommonIndent(lines.map(({ indent }) => indent)),
      marker: "",
      content: "",
    };
    return { ...filled, prefix: getContainerPrefix({ value, from: filled.from, line }) };
  }
}

function stripPrefix({ source, prefix }: { source: string; prefix: string }) {
  if (source.startsWith(prefix)) return source.slice(prefix.length);
  if (source.trim() === "") return "";
  // 同じ深さの引用でも `>` の後の空白は行ごとに違うことがある
  const { quote } = parseLine(source);
  return prefix.includes(">") ? source.slice(quote.length) : source;
}

function removeFence({ target, format }: { target: Target; format: FencedFormat }) {
  const { value, start, end } = target;
  const selected = findLines(target);
  const node = findNodes({ value, type: FENCED[format].nodeType }).find((candidate) => {
    const from = candidate.position?.start.offset ?? 0;
    const to = candidate.position?.end.offset ?? 0;
    const isFenced = /^(?:`{3}|~{3}|\$\$)/.test(getSource({ node: candidate, body: value }));
    return isFenced && findLineStart({ value, at: from }) <= selected.from && selected.to <= to;
  });
  if (!node) return null;
  const nodeStart = node.position?.start.offset ?? 0;
  const from = findLineStart({ value, at: nodeStart });
  const to = findLineEnd({ value, at: node.position?.end.offset ?? 0 });
  const prefix = value.slice(from, nodeStart);
  const [opening, ...contents] = value.slice(from, to).split("\n");
  if (/^[ \t>]*(?:`{3,}|~{3,}|\${2,})[ \t]*$/.test(contents.at(-1) ?? "")) contents.pop();
  // `- ```` のように項目の記号と同じ行で始まるときは、項目を残す
  const kept = /[^\s>]/.test(prefix) ? [prefix.trimEnd()] : [];
  const text = [...kept, ...contents].join("\n");
  if (start !== end) return makeEdit({ from, to, text });
  const moved = start - from - opening.length - 1 + (kept.length ? kept[0].length + 1 : 0);
  const caret = Math.min(Math.max(moved, 0), text.length);
  return makeEdit({ from, to, text, select: { from: caret, to: caret } });
}

function findNodes<Type extends Nodes["type"]>({
  value,
  type,
}: {
  value: string;
  type: Type;
}): Extract<Nodes, { type: Type }>[] {
  const found: Extract<Nodes, { type: Type }>[] = [];
  const visit = (node: Nodes) => {
    if (node.type === type) found.push(node as Extract<Nodes, { type: Type }>);
    if ("children" in node) for (const child of node.children) visit(child);
  };
  visit(parseMarkdown({ body: value }));
  return found;
}

function insertBreak({ target }: { target: Target }) {
  const { value, start, end } = target;
  const selected = trimRange({ value, from: start, to: end });
  const selectedText = value.slice(selected.from, selected.to);
  if (selectedText.includes("\n")) {
    const text = selectedText.replace(/([^\s\\>]) ?\n(?=[ \t>]*[^\s>])/g, "$1\\\n");
    return makeEdit({ ...selected, text });
  }

  const at = end;
  const lineStart = findLineStart({ value, at });
  const lineEnd = findLineEnd({ value, at });
  const line = parseLine(value.slice(lineStart, lineEnd));
  const before = parseLine(value.slice(lineStart, at));
  const isBreakable = before.content.trim() !== "" && getBlock(line) !== "heading";
  const isEscaping = countRunBefore({ value, at, char: "\\" }) % 2 === 1;
  const mark = isBreakable && !isEscaping ? "\\" : "";
  if (isBreakable && at === lineEnd && lineEnd < value.length) {
    const next = parseLine(value.slice(lineEnd + 1, findLineEnd({ value, at: lineEnd + 1 })));
    if (getBlock(next) === "plain" && getQuoteDepth(next) === getQuoteDepth(line)) {
      const caret = mark.length + 1 + next.quote.length + next.indent.length;
      return makeEdit({ from: at, to: at, text: mark, select: { from: caret, to: caret } });
    }
  }
  const indent =
    getBlock(line) === "list" && isBreakable ? " ".repeat(getContentColumn(line)) : line.indent;
  const text = `${mark}\n${line.quote}${indent}`;
  return makeEdit({ from: at, to: at, text, select: { from: text.length, to: text.length } });
}

const LINK =
  /(?<!!)\[((?:[^[\]\\\n]|\\.)*)\](?:\((?:<[^<>\n]*>|[^\s()<>]*)(?:[ \t]+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\([^()]*\)))?\)|\[(?!\^)[^[\]\n]+\])/g;
const IMAGE =
  /!\[((?:[^[\]\\\n]|\\.)*)\]\((?:<[^<>\n]*>|[^\s()<>]*)(?:[ \t]+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\([^()]*\)))?\)/g;
const DEFINITION_LINE = /^ {0,3}\[(?!\^)[^[\]\n]+\]:/;

function formatLink({
  target,
  format,
}: {
  target: Target;
  format: "link" | "image" | "reference";
}): MarkdownEdit {
  const { value } = target;
  const { from, to } = findLinkText(target);
  const removed = removeLink({ value, from, to, pattern: format === "image" ? IMAGE : LINK });
  if (removed) return removed;

  const lineStart = findLineStart({ value, at: from });
  if (format === "reference" && DEFINITION_LINE.test(value.slice(lineStart, to))) {
    return makeEdit({ from, to, text: value.slice(from, to) });
  }
  const selected = value.slice(from, to);
  const url = findUrl({ text: selected, acceptsPath: format === "image" });
  const isPlaceholder = selected === "" || url !== null;
  const placeholder = format === "image" ? "画像の説明" : "リンクの文字";
  const label = isPlaceholder ? placeholder : escapeUnbalancedBrackets(selected);
  // 直前の `!` とつながると画像になる
  const lead = format !== "image" && /(?<!\\)!$/.test(value.slice(0, from)) ? " " : "";
  const open = `${lead}${format === "image" ? "!" : ""}[`;
  const labelRange = { from: open.length, to: open.length + label.length };
  const destination = url ?? EMPTY_URL;

  if (format === "reference") {
    const { name, isDefined } = findReferenceName({ value, url });
    const link = `${open}${label}][${name}]`;
    if (isDefined) return makeEdit({ from, to, text: link, select: labelRange });
    // 書きかけのコードや数式の末尾に追記すると、定義もその一部になってしまう。
    const definition = `[${name}]: ${printDestination(destination)}`;
    const last = parseMarkdown({ body: `${value}\n\n${definition}` }).children.at(-1);
    const block =
      last?.type === "code" || last?.type === "math" ? last.position?.start.offset : undefined;
    const limit =
      block !== undefined && block >= to ? findLineStart({ value, at: block }) : value.length;
    const rest = value.slice(to, limit);
    const text = `${link}${rest}${separateDefinition({ value: value.slice(0, limit), rest })}${definition}`;
    return makeEdit({
      from,
      to: limit,
      text: limit < value.length ? `${text}\n\n` : value.endsWith("\n") ? `${text}\n` : text,
      select: isPlaceholder
        ? labelRange
        : { from: text.length - destination.length, to: text.length },
    });
  }
  const beforeUrl = `${open}${label}](`;
  return makeEdit({
    from,
    to,
    text: `${beforeUrl}${printDestination(destination)})`,
    select: isPlaceholder
      ? labelRange
      : { from: beforeUrl.length, to: beforeUrl.length + destination.length },
  });
}

/** リンクは段落をまたげないので、段落の途中の改行でなければ最初の行だけを対象にする。 */
function findLinkText(target: Target): Range {
  const { value } = target;
  const ranges = findContentRanges(target);
  if (ranges.length === 0) {
    const caret = findCaret(target);
    return { from: caret, to: caret };
  }
  const [first] = ranges;
  const last = ranges[ranges.length - 1];
  const isOneParagraph = value
    .slice(findLineStart({ value, at: first.from }), last.to)
    .split("\n")
    .every((source, index) => {
      const line = parseLine(source);
      return index === 0
        ? ranges.length === 1 || getBlock(line) !== "heading"
        : getBlock(line) === "plain" && line.quote === "";
    });
  return isOneParagraph ? { from: first.from, to: last.to } : first;
}

function removeLink({
  value,
  from,
  to,
  pattern,
}: Range & { value: string; pattern: RegExp }): MarkdownEdit | null {
  const lineStart = findLineStart({ value, at: from });
  for (const match of value.slice(lineStart, findLineEnd({ value, at: from })).matchAll(pattern)) {
    const linkFrom = lineStart + match.index;
    const linkTo = linkFrom + match[0].length;
    const isInside =
      from === to ? linkFrom < from && to < linkTo : linkFrom <= from && to <= linkTo;
    if (isInside) return makeEdit({ from: linkFrom, to: linkTo, text: match[1] });
  }
  return null;
}

function findUrl({ text, acceptsPath }: { text: string; acceptsPath: boolean }) {
  if (/^https?:\/\/[^\s<>\\]+$/i.test(text)) return text;
  if (/^www\.[^\s<>\\]+$/i.test(text)) return `https://${text}`;
  return acceptsPath && /^\/blog\/media\/[^\s<>\\]+$/.test(text) ? text : null;
}

function printDestination(url: string) {
  // `&copy;` のような文字参照は、Markdown の解釈で別の文字に変わる
  const escaped = url.replace(/&(?=#?\w+;)/g, "&amp;");
  return /[()]/.test(escaped) ? `<${escaped}>` : escaped;
}

function escapeUnbalancedBrackets(text: string) {
  let depth = 0;
  for (const [bracket] of text.matchAll(/\\.|[[\]]/g)) {
    if (bracket === "[") depth += 1;
    if (bracket === "]") depth -= 1;
    if (depth < 0) break;
  }
  return depth === 0 ? text : text.replace(/\\.|[[\]]/g, (part) => part.padStart(2, "\\"));
}

/** 同じ URL の定義があれば使い回す。無ければ、未定義の参照も含めて使われていない名前を付ける。 */
function findReferenceName({ value, url }: { value: string; url: string | null }) {
  const definitions = new Map<string, Definition>();
  for (const definition of findNodes({ value, type: "definition" })) {
    // 同じ名前の定義は最初のものだけが使われる
    if (!definitions.has(definition.identifier)) definitions.set(definition.identifier, definition);
  }
  const defined = [...definitions.values()].find((definition) => definition.url === url);
  if (defined) return { name: defined.label ?? defined.identifier, isDefined: true };
  const numbers = [...value.matchAll(/\[ref-(\d{1,9})\]/gi)].map((match) => Number(match[1]));
  return { name: `ref-${numbers.reduce((a, b) => Math.max(a, b), 0) + 1}`, isDefined: false };
}

function separateDefinition({ value, rest }: { value: string; rest: string }) {
  if (rest.endsWith("\n\n")) return "";
  const lastLine = value.trimEnd().split("\n").at(-1) ?? "";
  const isAfterDefinition = rest.trim() !== "" && DEFINITION_LINE.test(lastLine);
  const newlines = isAfterDefinition ? 1 : 2;
  return "\n".repeat(Math.max(0, newlines - (rest.endsWith("\n") ? 1 : 0)));
}

export function inLiteralBlock({ value, start }: Pick<Target, "value" | "start">) {
  const body = value.slice(0, start);
  if (!/`{3}|~{3}|\$\$/.test(body)) return false;
  let last: Nodes | undefined = parseMarkdown({ body }).children.at(-1);
  while (last && "children" in last) last = last.children.at(-1);
  return last?.type === "math" || last?.type === "code";
}
