import { afterEach, expect, it } from "vitest";
import { insertText, surroundWithBlankLines } from "./insert-text";

function makeTextarea({ value, cursor }: { value: string; cursor: number }) {
  const textarea = document.createElement("textarea");
  document.body.append(textarea);
  textarea.value = value;
  textarea.setSelectionRange(cursor, cursor);
  return textarea;
}

afterEach(() => document.body.replaceChildren());

it("画像の記法を入れて、alt を書く位置にカーソルを置く", () => {
  const textarea = makeTextarea({ value: "前後", cursor: 1 });
  insertText({ textarea, text: "![](/blog/media/x)", selectAt: 2 });
  expect(textarea.value).toBe("前![](/blog/media/x)後");
  expect(textarea.selectionStart).toBe(3);
  expect(textarea).toHaveFocus();
});

it("ほかの欄に入力している間に画像が届いても、入力先を奪わない", () => {
  const textarea = makeTextarea({ value: "本文", cursor: 2 });
  const title = document.createElement("input");
  document.body.append(title);
  title.focus();
  insertText({ textarea, text: "![](/x)", selectAt: 2 });
  expect(textarea.value).toBe("本文![](/x)");
  expect(title).toHaveFocus();
});

it("商品の行を空行で囲む", () => {
  const textarea = makeTextarea({ value: "前の文\n次の文", cursor: 3 });
  const text = surroundWithBlankLines({ textarea, text: "::product[a]" });
  insertText({ textarea, text });
  expect(textarea.value).toBe("前の文\n\n::product[a]\n\n次の文");
});
