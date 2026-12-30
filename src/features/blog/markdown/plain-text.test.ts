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
