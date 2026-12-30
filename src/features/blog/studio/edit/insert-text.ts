function isTypingElsewhere({ textarea }: { textarea: HTMLTextAreaElement }) {
  const active = document.activeElement;
  return (
    active !== textarea &&
    (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)
  );
}

/** カーソル位置に文字を入れ、入れた文字の先頭から selectAt 文字目にカーソルを置く。 */
export function insertText({
  textarea,
  text,
  selectAt = text.length,
}: {
  textarea: HTMLTextAreaElement;
  text: string;
  selectAt?: number;
}) {
  const start = textarea.selectionStart;
  const keepsFocusElsewhere = isTypingElsewhere({ textarea });
  if (!keepsFocusElsewhere) textarea.focus();
  // execCommand は非推奨だが、挿入を「元に戻す」で取り消せる方法がほかに無い
  const isInserted =
    !keepsFocusElsewhere && (document.execCommand?.("insertText", false, text) ?? false);
  if (!isInserted) {
    textarea.setRangeText(text, start, textarea.selectionEnd, "end");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }
  if (!keepsFocusElsewhere) textarea.setSelectionRange(start + selectAt, start + selectAt);
}

/** 前後の文とつながると商品として扱われないので、空行で囲む。 */
export function surroundWithBlankLines({
  textarea,
  text,
}: {
  textarea: HTMLTextAreaElement;
  text: string;
}) {
  const before = textarea.value.slice(0, textarea.selectionStart);
  const after = textarea.value.slice(textarea.selectionEnd);
  const lead =
    before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const tail =
    after === "" ? "\n" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  return `${lead}${text}${tail}`;
}
