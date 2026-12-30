import { expect, test } from "vitest";
import { checkPost } from "@/features/blog/markdown/check-post";
import type { BlogPostKind } from "@/features/blog/model";

const known = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const unknown = "bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb";

function check({
  body,
  title = "題名",
  kind = "article",
}: {
  body: string;
  title?: string;
  kind?: BlogPostKind;
}) {
  return checkPost({
    kind,
    content: { title, body, excerpt: "", tags: [] },
    knownAssetIds: new Set([known]),
    knownProductIds: new Set(["usb"]),
  }).map(({ level, code, line }) => [level, code, line]);
}

test("問題の無い本文には何も出さない", () => {
  const body = `## 見出し\n\n![写真](/blog/media/${known})\n\n::product[usb]\n\n[戻る](#見出し)\n\n文[^1]\n\n\`\`\`ts\n1\n\`\`\`\n\n[^1]: 注`;
  expect(check({ body })).toEqual([]);
});

test("題名の無い記事と空の本文は公開できず、題名の無い短文は公開できる", () => {
  expect(check({ title: " ", body: "文" })).toEqual([["error", "empty-title", undefined]]);
  expect(check({ body: " \n" })).toEqual([["error", "empty-body", undefined]]);
  expect(check({ kind: "short", title: "", body: "文" })).toEqual([]);
});

test("公開すると壊れるものを、行番号付きの error にする", () => {
  const body = [
    `![x](/blog/media/${unknown})`,
    `[原寸](/blog/media/${unknown}/640)`,
    "::product[nothing]",
    "::product[Bad ID]",
    "[x](JavaScript:alert(1))",
    "![x](./local.png)",
    "::product[usb]\n::product[usb]",
  ].join("\n\n");
  expect(check({ body })).toEqual([
    ["error", "unknown-image", 1],
    ["error", "unknown-image", 3],
    ["error", "unknown-product", 5],
    ["error", "invalid-product", 7],
    ["error", "unsafe-link", 9],
    ["error", "unsafe-image", 11],
    ["error", "invalid-product", 13],
    ["error", "invalid-product", 14],
  ]);
});

test("直したほうがよいものを warning にする", () => {
  const body = [
    "# 大見出し",
    "#### 飛んだ見出し",
    `![](/blog/media/${known})`,
    "[x](#無い)",
    "a <b>c</b>",
    "```\ncode\n```",
  ].join("\n\n");
  expect(check({ body })).toEqual([
    ["warning", "h1", 1],
    ["warning", "skipped-heading", 3],
    ["warning", "empty-alt", 5],
    ["warning", "broken-anchor", 7],
    ["warning", "raw-html", 9],
    ["warning", "code-without-language", 11],
  ]);
});

test("カードとして表示されない書き方だけを error にする", () => {
  const url = "https://example.com/a";
  const body = [
    `::card[名前](${url})`,
    `::ad[](<${url}>)`,
    `文\n::ad[名前](${url})`,
    `- ::card[名前](${url})`,
    "::card[名前](http://example.com/a)",
    `\`::ad[名前](${url})\``,
  ].join("\n\n");
  expect(check({ body })).toEqual([
    ["error", "invalid-card", 6],
    ["error", "invalid-card", 8],
    ["error", "invalid-card", 10],
  ]);
});

test("定義の無い脚注は、名前ごとに最初の行で warning にする", () => {
  const body = [
    "一行目\n二行目[^1] と `code` の後[^注]",
    "もう一度[^1]",
    "## 見出し[^見出し]",
    "> 引用\n> **強調[^Bold]**",
    "| 表 |\n| --- |\n| 値[^cell] |",
    "![^bang]",
  ].join("\n\n");
  const expected = [
    ["warning", "missing-footnote", 2],
    ["warning", "missing-footnote", 2],
    ["warning", "missing-footnote", 6],
    ["warning", "missing-footnote", 9],
    ["warning", "missing-footnote", 13],
    ["warning", "missing-footnote", 15],
  ];
  expect(check({ body })).toEqual(expected);
  expect(check({ body, kind: "short" })).toEqual(expected);
  expect(check({ body: body.replaceAll("\n", "\r\n") })).toEqual(expected);
});

test("重複した脚注の定義は 2 つ目以降を、使っていない定義はその行を warning にする", () => {
  const body = [
    "文[^1] と[^Note]",
    "[^1]: 最初",
    "[^1]: 二つ目",
    "[^note]: 大文字と小文字は区別しない",
    "[^余り]: 使っていない",
    "[^2]: 自分だけが参照[^2]",
  ].join("\n\n");
  expect(check({ body })).toEqual([
    ["warning", "duplicate-footnote", 5],
    ["warning", "unused-footnote", 9],
    ["warning", "unused-footnote", 11],
  ]);
});

test("脚注の中から参照した脚注は、使っている定義とみなす", () => {
  const body = "文[^1]\n\n[^1]: 注[^2]\n\n[^2]: 注の注";
  expect(check({ body })).toEqual([]);
});

test("脚注の書き方に似た、脚注ではないものには warning を出さない", () => {
  const body = [
    "`[^1]` と ``a [^2]``",
    "```ts\n[^3]\n```",
    "    [^4]",
    "\\[^5] と [\\^6] と [^7\\] と &#91;^8]",
    "[^9](https://example.com/a) と [名前](https://example.com/[^10])",
    "https://example.com/[^11] と <https://example.com/?q=[^12]>",
    "[^13][参照] と ![^14](https://example.com/a.png)",
    "$[^15]$",
    "$$\n[^16]\n$$",
    "[^] と [^ 17] と [^18",
    '[参照]: https://example.com/a "[^19]"',
  ].join("\n\n");
  expect(check({ body }).filter(([, code]) => String(code).endsWith("footnote"))).toEqual([]);
});

test("記号が多すぎて文字のまま表示される参照があっても、定義を未使用とみなさない", () => {
  const body = `${"[^1]".repeat(2_001)}\n\n[^1]: 注`;
  expect(check({ body })).toEqual([]);
});
