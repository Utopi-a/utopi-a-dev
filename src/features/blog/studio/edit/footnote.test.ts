import { render, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { renderMarkdown } from "@/features/blog/markdown/render-markdown";
import { hasInsertedReference, insertFootnote, listFootnotes } from "./footnote";

type Note = Parameters<typeof insertFootnote>[0]["note"];

/** `«` と `»` で選択範囲を、`|` でカーソルを示した本文に脚注を入れ、結果のカーソルを `|` で示す。 */
function insert(marked: string, note: Note) {
  const value = marked.replace(/[«»|]/g, "");
  const cursor = marked.search(/[«|]/);
  const end = marked.includes("»") ? marked.indexOf("»") - 1 : cursor;
  const edit = insertFootnote({ value, start: cursor, end, note });
  const result = value.slice(0, edit.from) + edit.text + value.slice(edit.to);
  expect(edit.selectStart).toBe(edit.selectEnd);
  return {
    result,
    shown: `${result.slice(0, edit.selectStart)}|${result.slice(edit.selectStart)}`,
  };
}

function renderBody(body: string) {
  const { content } = renderMarkdown({
    kind: "article",
    body,
    images: new Map(),
    renderProduct: ({ productId }) => `商品 ${productId}`,
  });
  const { container } = render(content);
  return {
    root: container,
    references: [...container.querySelectorAll("[data-footnote-ref]")],
    notes: [...container.querySelectorAll<HTMLElement>("[data-footnotes] li")],
  };
}

describe("脚注の一覧", () => {
  test("名前付きと日本語の定義を、書かれた順に 1 行の文字列で返す", () => {
    const value =
      "本文[^1][^出典]\n\n[^出典]: **公式**の\n    [発表](https://example.com)\n\n    続き\n\n[^1]: 補足";
    expect(listFootnotes({ value })).toEqual([
      { id: "出典", text: "公式の 発表 続き" },
      { id: "1", text: "補足" },
    ]);
  });

  test("引用の中の定義を含め、コードの中の定義と未定義の参照は含めない", () => {
    const value = "本文[^3]\n\n```\n[^1]: コード\n```\n\n> [^2]: 引用";
    expect(listFootnotes({ value })).toEqual([{ id: "2", text: "引用" }]);
  });

  test("同じ名前の定義は、描画に使われる最初のものだけを返す", () => {
    const value = "本文[^Note]\n\n[^Note]: 先\n\n[^note]: 後";
    expect(listFootnotes({ value })).toEqual([{ id: "Note", text: "先" }]);
    expect(renderBody(value).notes[0]).toHaveTextContent("先");
  });

  test("返した id は、記号を含んでいてもそのまま参照に使える", () => {
    const value = "本文\n\n[^a\\]b]: 記号";
    const [{ id }] = listFootnotes({ value });
    const { result } = insert(value.replace("本文", "本文|"), { id });
    expect(renderBody(result).notes[0]).toHaveTextContent("記号");
  });
});

describe("新しい脚注", () => {
  test.each([
    ["カーソル位置", "日本語|の文。", "日本語[^1]|の文。\n\n[^1]: 補足"],
    ["選択範囲の後", "前«強調»後\n", "前強調[^1]|後\n\n[^1]: 補足"],
    ["行ごと選んだとき", "«## 見出し\n»\n本文", "## 見出し[^1]|\n\n本文\n\n[^1]: 補足"],
    ["空の本文", "|", "[^1]|\n\n[^1]: 補足"],
  ])("%sに参照を、末尾に定義を足す", (_name, marked, shown) => {
    expect(insert(marked, { text: "補足" }).shown).toBe(shown);
  });

  test.each([
    ["定義", "本文|[^2]\n\n[^2]: 既存", "3"],
    ["定義の無い参照", "本文|[^1]", "2"],
    ["名前付きの定義だけ", "本文|[^出典]\n\n[^出典]: 既存", "1"],
    ["コードの中の記号", "本文|\n\n```\n[^7]\n```", "1"],
  ])("%sを踏まえて番号を決める", (_name, marked, id) => {
    const { result } = insert(marked, { text: "追加" });
    expect(listFootnotes({ value: result })).toContainEqual({ id, text: "追加" });
  });

  test("脚注の文に書いた定義の無い参照とも番号が重ならない", () => {
    expect(insert("本文|", { text: "[^1] を参照" }).shown).toBe("本文[^2]|\n\n[^2]: [^1] を参照");
  });

  test("複数行の文を、コードブロックも含めて 1 つの脚注として表示する", () => {
    const text = "一段落目\r\n続き\n\n```js\nconst a = 1;\n\n  a;\n```\n\n二段落目\n";
    const { result } = insert("本文|\n\n- 項目", { text });
    const { notes } = renderBody(result);
    expect(notes).toHaveLength(1);
    expect(within(notes[0]).getByText(/一段落目/)).toHaveTextContent("一段落目 続き");
    expect(notes[0].querySelector("pre code")?.textContent).toBe("const a = 1;\n\n  a;\n");
    expect(within(notes[0]).getByText(/二段落目/)).toBeInTheDocument();
  });

  test("続けて足した脚注が、それぞれの文に結び付く", () => {
    const first = insert("一つ目|と二つ目", { text: "甲" }).result;
    const second = insert(first.replace("二つ目", "二つ目|"), { text: "乙" }).result;
    expect(second).toBe("一つ目[^1]と二つ目[^2]\n\n[^1]: 甲\n\n[^2]: 乙");
    const { references, notes } = renderBody(second);
    expect(references).toHaveLength(2);
    expect(notes.map((note) => note.querySelector("p")?.firstChild?.textContent?.trim())).toEqual([
      "甲",
      "乙",
    ]);
  });

  test("HTML を書いても、タグにせず文字として表示する", () => {
    const { root, notes } = renderBody(
      insert("本文|", { text: "<img src=x onerror=alert(1)>" }).result,
    );
    expect(root.querySelector("img")).toBeNull();
    expect(notes[0]).toHaveTextContent("<img src=x onerror=alert(1)>");
  });
});

describe("記法の境目", () => {
  test("コードブロックの直後では、閉じる記号を壊さずに段落を分ける", () => {
    const { result, shown } = insert("«```js\nコード\n```»\n次の文", { text: "補足" });
    expect(shown).toBe("```js\nコード\n```\n\n[^1]|\n\n次の文\n\n[^1]: 補足");
    const { root, references } = renderBody(result);
    expect(root.querySelector("pre code")?.textContent).toBe("コード\n");
    expect(references).toHaveLength(1);
  });

  test("商品の直後でも、商品の表示を残す", () => {
    const { root, references } = renderBody(insert("«::product[camera]»", { text: "補足" }).result);
    expect(root).toHaveTextContent("商品 camera");
    expect(references).toHaveLength(1);
  });

  test("URL だけのリンクの直後では、リンク先に参照を含めない", () => {
    const { result } = insert("詳細は «https://example.com/a»", { text: "補足" });
    const { root, references } = renderBody(result);
    expect(root.querySelector("p a")).toHaveAttribute("href", "https://example.com/a");
    expect(references).toHaveLength(1);
  });

  test.each([
    ["前の文", "本文|\n```js\nコード", "本文[^1]|\n\n[^1]: 補足\n\n```js\nコード"],
    ["前の行の途中", "本|文\n\n<!-- 下書き", "本[^1]|文\n\n[^1]: 補足\n\n<!-- 下書き"],
    ["ブロックの中", "本文\n\n```js\nコ|ード", "本文\n\n[^1]: 補足\n\n```js\nコ[^1]|ード"],
  ])("末尾のブロックが閉じていなければ、定義をその前に置く（%s）", (_name, marked, shown) => {
    const { result, shown: actual } = insert(marked, { text: "補足" });
    expect(actual).toBe(shown);
    expect(listFootnotes({ value: result })).toEqual([{ id: "1", text: "補足" }]);
  });
});

test("登録済みの脚注は参照だけを足し、複数の場所から同じ脚注へつなぐ", () => {
  const { result, shown } = insert("一か所目[^出典]と«二か所目»。\n\n[^出典]: 公式の発表", {
    id: "出典",
  });
  expect(shown).toBe("一か所目[^出典]と二か所目[^出典]|。\n\n[^出典]: 公式の発表");
  const { references, notes } = renderBody(result);
  expect(references).toHaveLength(2);
  expect(notes).toHaveLength(1);
  expect(within(notes[0]).getAllByRole("link", { name: /へ戻る/ })).toHaveLength(2);
});

test.each([
  "元の注[^1]\n\n|[^1]: 出典",
  "[文|章](https://example.com)",
  "[文|章][a]\n\n[a]: /blog",
])("リンク内や定義の直前へ脚注を入れない %s", (marked) => {
  const start = marked.indexOf("|");
  const value = marked.replace("|", "");
  const edit = insertFootnote({ value, start, end: start, note: { text: "補足" } });
  expect(hasInsertedReference({ value, edit })).toBe(false);
});
