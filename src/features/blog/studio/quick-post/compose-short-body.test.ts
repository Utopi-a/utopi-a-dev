import { expect, it } from "vitest";
import { parseMarkdown } from "@/features/blog/markdown/parse-markdown";
import { composeShortBody } from "./compose-short-body";

const assetId = "4cad7bed-30a9-44c9-ae1e-72385fb8850b";

it("記号や改行のある説明でも、書いたとおりの代替テキストを持つ画像になる", () => {
  const alt = "表示 [80W](x) と\n*実測* \\ ] `20W` & $5$ <b>";
  const body = composeShortBody({ text: "測った。\n", photos: [{ assetId, alt }] });
  const [text, image] = parseMarkdown({ body }).children;
  expect(text).toMatchObject({ type: "paragraph" });
  expect(image).toMatchObject({
    type: "paragraph",
    children: [
      {
        type: "image",
        url: `/blog/media/${assetId}`,
        alt: "表示 [80W](x) と *実測* \\ ] `20W` & $5$ <b>",
      },
    ],
  });
});

it("写真だけなら画像から始める", () => {
  expect(composeShortBody({ text: "", photos: [{ assetId, alt: "" }] })).toBe(
    `![](/blog/media/${assetId})`,
  );
});
