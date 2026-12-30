import { expect, it } from "vitest";
import { locateComments } from "./locate-comments";

const comment = (patch: object) => ({
  id: "c",
  revision: 1,
  blockIndex: 1 as number | null,
  quote: "同じ文",
  body: "直す",
  createdAt: "",
  resolvedAt: null,
  ...patch,
});
const blocks = ["同じ文", "足した文", "別の文", "同じ文"].map((source, index) => ({
  index,
  source,
}));

it("本文が変わったメモを、同じ文の近い段落へ付け直す", () => {
  const located = locateComments({
    blocks,
    comments: [
      comment({ id: "near", blockIndex: 2 }),
      comment({ id: "missing", quote: "消えた文" }),
      comment({ id: "whole", blockIndex: null, quote: "" }),
      comment({ id: "done", resolvedAt: "2026-12-30" }),
    ],
  });
  expect(located.map(({ comment: { id }, ...rest }) => ({ id, ...rest }))).toEqual([
    { id: "near", blockIndex: 3, isMissing: false },
    { id: "missing", blockIndex: null, isMissing: true },
    { id: "whole", blockIndex: null, isMissing: false },
  ]);
});
