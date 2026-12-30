import type { KeyboardEvent } from "react";
import { insertText } from "./insert-text";
import type { MarkdownEdit as Edit, Target as Selection } from "./markdown-format";
import { formatMarkdown, type MarkdownFormat } from "./markdown-format";

export type { Edit, Selection };

export function readSelection(textarea: HTMLTextAreaElement): Selection {
  return { value: textarea.value, start: textarea.selectionStart, end: textarea.selectionEnd };
}

export function applyEdit(textarea: HTMLTextAreaElement, edit: Edit) {
  if (textarea.readOnly || textarea.disabled) return;
  const { from, to, text, selectStart, selectEnd } = edit;
  textarea.focus();
  textarea.setSelectionRange(from, to);
  insertText({ textarea, text, selectAt: selectStart - from });
  textarea.setSelectionRange(selectStart, selectEnd);
}

export const shortcuts: Partial<Record<MarkdownFormat, string>> = {
  bold: "B",
  italic: "I",
  link: "K",
  code: "E",
  strike: "Shift+X",
};

export function markdownKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
  const textarea = event.currentTarget;
  if (
    event.defaultPrevented ||
    event.nativeEvent.isComposing ||
    event.keyCode === 229 ||
    event.altKey ||
    textarea.readOnly ||
    textarea.disabled
  )
    return;
  if (event.ctrlKey || event.metaKey) {
    const chord = (event.shiftKey ? "Shift+" : "") + event.key.toUpperCase();
    for (const [format, key] of Object.entries(shortcuts)) {
      if (key !== chord) continue;
      event.preventDefault();
      applyEdit(
        textarea,
        formatMarkdown({ ...readSelection(textarea), format: format as MarkdownFormat }),
      );
      return;
    }
  } else if (event.key === "Enter" && !event.shiftKey) {
    const edit = continueList(readSelection(textarea));
    if (edit) {
      event.preventDefault();
      applyEdit(textarea, edit);
    }
  }
}

export function continueList({ value, start, end }: Selection): Edit | null {
  if (start !== end || (value[end] && value[end] !== "\n")) return null;
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const line = value.slice(lineStart, start);
  const match = /^( {0,3})([-*+]|(\d{1,9})([.)]))[ \t]+(\[[ xX]\](?:[ \t]+|$))?/.exec(line);
  if (!match || /^(?: *([-*_]))(?: *\1){2,} *$/.test(line)) return null;
  // コード例の中で箇条書きが増えないよう、閉じていないフェンスの内側では補完しない。
  let open = "";
  for (const fence of value.slice(0, lineStart).matchAll(/^ {0,3}(`{3,}|~{3,})(.*)$/gm)) {
    const marker = fence[1];
    if (!open) open = marker;
    else if (marker.startsWith(open) && !fence[2].trim()) open = "";
  }
  if (open) return null;
  const [, indent, bullet, number, delimiter, task] = match;
  const marker = number ? `${Number(number) + 1}${delimiter}` : bullet;
  const empty = !line.slice(match[0].length).trim();
  const text = empty ? "" : `\n${indent}${marker} ${task ? "[ ] " : ""}`;
  const from = empty ? lineStart : start;
  return { from, to: end, text, selectStart: from + text.length, selectEnd: from + text.length };
}
