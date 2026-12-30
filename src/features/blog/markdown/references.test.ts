import { expect, test } from "vitest";
import { extractReferences } from "@/features/blog/markdown/references";

const [a, b, c, d] = ["a", "b", "c", "d"].map(
  (x) => `${x.repeat(8)}-1111-4111-8111-${x.repeat(12)}`,
);

test("画像、参照形式の画像、画像へのリンク、商品を重複なく拾う", () => {
  const body = [
    `![x](/blog/media/${a}) ![x](/blog/media/${a})`,
    "![x][ref]",
    `[原寸](/blog/media/${c}) と [幅違い](/blog/media/${d}/1600)`,
    "::product[usb]",
    "> ::product[cable]",
    `[ref]: /blog/media/${b}`,
  ].join("\n\n");
  expect(extractReferences({ body })).toEqual({
    assetIds: [a, b, c, d],
    productIds: ["usb", "cable"],
  });
});

test("描画されないものは拾わない", () => {
  const body = [
    `\`![x](/blog/media/${a})\``,
    `\`\`\`\n![x](/blog/media/${a})\n\n::product[usb]\n\`\`\``,
    `<img src="/blog/media/${b}">`,
    `文字だけの /blog/media/${c}`,
    `[使わない定義]: /blog/media/${d}`,
    `[^参照されない脚注]: ![x](/blog/media/${d})`,
    `![x](/blog/media/${a}/640)`,
    "文中の ::product[usb]",
  ].join("\n\n");
  expect(extractReferences({ body })).toEqual({ assetIds: [], productIds: [] });
});
