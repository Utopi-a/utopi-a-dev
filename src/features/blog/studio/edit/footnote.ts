import type { Nodes } from "mdast";
import { SKIP, visit } from "unist-util-visit";
import { getSource, parseMarkdown } from "@/features/blog/markdown/parse-markdown";
import { collectText } from "@/features/blog/markdown/plain-text";
import type { Edit } from "./markdown-input";

type Footnote = { id: string; text: string };

export function listFootnotes({ value }: { value: string }): Footnote[] {
  const footnotes = new Map<string, Footnote>();
  visit(parseMarkdown({ body: value }), "footnoteDefinition", (node) => {
    // label はエスケープが外れているので、参照にそのまま書ける形を原文から取る
    const id = /^\[\^((?:\\.|[^\]\\])+)\]:/.exec(getSource({ node, body: value }))?.[1];
    // 同じ名前の定義は、描画では最初のものだけが使われる
    if (!id || footnotes.has(node.identifier)) return;
    const text = node.children
      .map(collectText)
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    footnotes.set(node.identifier, { id, text });
  });
  return [...footnotes.values()];
}

export function insertFootnote({
  value,
  start,
  end,
  note,
}: {
  value: string;
  start: number;
  end: number;
  note: { text: string } | { id: string };
}): Edit {
  // 行ごと選ぶと末尾の改行も選択に入るが、参照は次の行ではなく選んだ文に付ける
  let at = end;
  while (at > start && value[at - 1] === "\n") at -= 1;

  const id = "id" in note ? note.id : findNextId({ bodies: [value, note.text] });
  const { lead, tail } = findSeparators({ value, at });
  const marker = `${lead}[^${id}]`;
  const reference = `${marker}${tail}`;
  if ("id" in note) {
    const caret = at + marker.length;
    return { from: at, to: at, text: reference, selectStart: caret, selectEnd: caret };
  }

  const definition = toDefinition({ id, text: note.text });
  const body = value.slice(0, at) + reference + value.slice(at);
  const { offset, text } = placeDefinition({ body, definition });
  const result = body.slice(0, offset) + text + body.slice(offset);
  const from = Math.min(at, offset);
  const keptAfter = body.length - Math.max(at + reference.length, offset);
  const caret = at + marker.length + (offset <= at ? text.length : 0);
  return {
    from,
    to: value.length - keptAfter,
    text: result.slice(from, result.length - keptAfter),
    selectStart: caret,
    selectEnd: caret,
  };
}

/** 定義の無い `[^1]` も番号を使っているとみなし、新しい定義と結び付かないようにする。 */
function findNextId({ bodies }: { bodies: string[] }) {
  let max = 0;
  const used = new Set<string>();
  for (const body of bodies) {
    visit(parseMarkdown({ body }), (node) => {
      for (const [, digits] of getLabels(node).matchAll(/\[\^(\d{1,10})\]/g)) {
        used.add(digits);
        if (digits.length <= 9) max = Math.max(max, Number(digits));
      }
    });
  }
  while (used.has(String(max + 1))) max++;
  return String(max + 1);
}

function getLabels(node: Nodes) {
  switch (node.type) {
    case "footnoteDefinition":
    case "footnoteReference":
      return `[^${node.identifier}]`;
    case "text":
      return node.value;
    default:
      return "";
  }
}

/** 直前の記法に続けて書くとその記法が壊れる場所では、参照を離して書く。 */
function findSeparators({ value, at }: { value: string; at: number }) {
  let lead = "";
  visit(parseMarkdown({ body: value }), (node) => {
    if (node.position?.end.offset !== at) return;
    const isBlock = node.type === "code" || node.type === "math" || node.type === "blogProduct";
    const isCard = node.type === "link" && node.data?.hProperties?.dataCard !== undefined;
    if (isBlock || isCard) lead = "\n\n";
    // URL だけを書いたリンクは、続く `[^1` まで URL に含めてしまう
    else if (node.type === "link" && !/^[[<]/.test(getSource({ node, body: value }))) lead = " ";
  });
  const rest = value.slice(at);
  const isSeparated = lead !== "\n\n" || !rest.trim() || rest.startsWith("\n\n");
  return { lead, tail: isSeparated ? "" : "\n" };
}

function toDefinition({ id, text }: { id: string; text: string }) {
  const [first, ...rest] = text.replace(/\r\n?/g, "\n").trim().split("\n");
  const continuation = rest.map((line) => (line.trim() ? `\n    ${line}` : "\n"));
  return `[^${id}]: ${first}${continuation.join("")}`;
}

function placeDefinition({ body, definition }: { body: string; definition: string }) {
  const atEnd = { offset: body.length, text: `${toBlankLine({ before: body })}${definition}` };
  const definitionStart = body.length + atEnd.text.length - definition.length;
  const { children } = parseMarkdown({ body: body + atEnd.text });
  const last = children.at(-1);
  if (last?.type === "footnoteDefinition" && last.position?.start.offset === definitionStart) {
    return atEnd;
  }
  // 閉じていないコードブロックなどは末尾の定義まで飲み込むので、そのブロックの前に置く
  const offset = body.lastIndexOf("\n", (last?.position?.start.offset ?? 0) - 1) + 1;
  const before = body.slice(0, offset);
  return { offset, text: `${toBlankLine({ before })}${definition}\n\n` };
}

function toBlankLine({ before }: { before: string }) {
  if (before === "" || before.endsWith("\n\n")) return "";
  return before.endsWith("\n") ? "\n" : "\n\n";
}

export function hasInsertedReference({ value, edit }: { value: string; edit: Edit }) {
  const body = value.slice(0, edit.from) + edit.text + value.slice(edit.to);
  const tree = parseMarkdown({ body });
  const previous = new Set<string>();
  visit(parseMarkdown({ body: value }), "footnoteDefinition", (node) => {
    previous.add(node.identifier);
  });
  let found = false;
  visit(tree, (node) => {
    if (node.type === "link" || node.type === "linkReference") return SKIP;
    if (node.type === "footnoteDefinition") previous.delete(node.identifier);
    if (node.type === "footnoteReference" && node.position?.end.offset === edit.selectStart)
      found = true;
  });
  return found && !previous.size;
}
