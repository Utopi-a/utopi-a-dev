import { expect, it } from "vitest";
import { toMarkdownFile } from "./to-markdown-file";

it("値を JSON で書いた front matter の後に、本文をそのまま続ける", () => {
  expect(
    toMarkdownFile({
      id: "3f0c",
      revision: 4,
      kind: "article",
      title: '改行\nと "引用"',
      excerpt: "",
      tags: ["日記", "a: b"],
      body: "---\n本文\n",
    }),
  ).toBe(
    [
      "---",
      'id: "3f0c"',
      "revision: 4",
      'kind: "article"',
      'title: "改行\\nと \\"引用\\""',
      'excerpt: ""',
      'tags: ["日記","a: b"]',
      "---",
      "",
      "---",
      "本文",
      "",
    ].join("\n"),
  );
});
