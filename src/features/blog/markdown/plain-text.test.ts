import { expect, test } from "vitest";
import { toPlainText } from "@/features/blog/markdown/plain-text";

test("記法を除いて 1 行の文字列にする", () => {
  const body = [
    "## **見出し**",
    "一行目の `code` と $x^2$、[リンク](https://example.com)。\n二行目<br>です[^1]",
    "- 項目\n- [x] 済み",
    "| 列 | 値 |\n| - | - |\n| a | b |",
    "```ts\nconst hidden = 1;\n```",
    "$$\nhidden\n$$",
    "::product[hidden]",
    "![hidden](https://example.com/a.png)",
    "[^1]: hidden",
  ].join("\n\n");
  expect(toPlainText({ body })).toBe(
    "見出し 一行目の code と x^2、リンク。 二行目です 項目 済み 列 値 a b",
  );
});

test.each([
  ["買った https://amzn.to/abc123 が良い", "買った Amazon が良い"],
  ["<https://www.amazon.co.jp/dp/B000000000?tag=example-22>", "Amazon"],
  ["[充電器](https://amzn.to/abc123)", "充電器"],
  ["`https://amzn.to/abc123`", "https://amzn.to/abc123"],
  ["見て https://example.com/a", "見て https://example.com/a"],
  ["https://www.amazon.co.jp/dp/B000000000", "https://www.amazon.co.jp/dp/B000000000"],
  ["::card[名前](https://example.com/a)", "名前"],
  ["::ad[充電器](https://shop.example/a)", "充電器"],
  ["前\n\n::ad[](https://shop.example/a)", "前"],
])("%s は「%s」になり、広告の URL とカードの記法を残さない", (body, expected) => {
  expect(toPlainText({ body })).toBe(expected);
});
