import { ImageResponse } from "next/og";
import { siteMetadataConfig } from "@/features/portfolio/site-metadata";

export const postImageSize = { width: 1200, height: 630 };

/**
 * 和文フォントは数 MB あるので、題名に使う字だけを Google Fonts から取る。
 * 古いブラウザ向けの応答が返る既定の User-Agent なら、描画側が読める TrueType になる。
 */
async function loadTitleFont({ text }: { text: string }) {
  const signal = AbortSignal.timeout(4_000);
  const cssUrl = new URL("https://fonts.googleapis.com/css2?family=LINE+Seed+JP:wght@700");
  cssUrl.searchParams.set("text", text);
  const css = await fetch(cssUrl, { signal });
  if (!css.ok) throw new Error(`font css responded with ${css.status}`);
  const fontUrl = (await css.text()).match(
    /src: url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\) format\('(?:truetype|opentype)'\)/,
  )?.[1];
  if (!fontUrl) throw new Error("font css has no usable font");
  const font = await fetch(fontUrl, { signal });
  if (!font.ok) throw new Error(`font responded with ${font.status}`);
  return font.arrayBuffer();
}

const segmenter = new Intl.Segmenter("ja", { granularity: "word" });

/** 語の途中で改行しないための区切り。句読点と閉じ括弧は前の語に付け、行頭に出さない。 */
function splitIntoWords({ text }: { text: string }) {
  const words: string[] = [];
  for (const { segment } of segmenter.segment(text)) {
    if (words.length > 0 && /^[\p{Pe}\p{Pf}\p{Po}ー…\s]+$/u.test(segment)) {
      words[words.length - 1] += segment;
    } else {
      words.push(segment);
    }
  }
  return words;
}

/** 描画側は幅を字詰め前の値で測るので、和文を語のまま渡すと語の後ろに隙間が空く。 */
function splitIntoGlyphRuns({ word }: { word: string }) {
  return word.match(/[\x20-\x7e]+|[^\x20-\x7e]\p{M}*/gu) ?? [word];
}

/** 題名を描いた画像。フォントを取れないときは例外を投げる（字が欠けた画像を配らないため）。 */
export async function renderPostImage({ title }: { title: string }): Promise<ArrayBuffer> {
  const siteName = siteMetadataConfig.applicationName;
  const font = await loadTitleFont({ text: `${title}${siteName}…` });
  const characters = [...title];
  const text = characters.length > 90 ? `${characters.slice(0, 90).join("")}…` : title;
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: "100%",
        height: "100%",
        padding: "80px 88px 64px",
        backgroundColor: "#fdfcfe",
        borderLeft: "24px solid #7145a3",
        color: "#262430",
        fontFamily: "LINE Seed JP",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          maxHeight: 440,
          overflow: "hidden",
          fontSize: characters.length > 60 ? 48 : characters.length > 28 ? 60 : 76,
          lineHeight: 1.4,
          letterSpacing: "-0.02em",
        }}
      >
        {splitIntoWords({ text }).map((word, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 1 回だけ描く画像で、同じ語が何度も現れる
          <div key={index} style={{ display: "flex", flexWrap: "wrap", maxWidth: "100%" }}>
            {splitIntoGlyphRuns({ word }).map((run, runIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 同上
              <span key={runIndex} style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                {run}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", fontSize: 32, color: "#7145a3" }}>{siteName}</div>
    </div>,
    { ...postImageSize, fonts: [{ name: "LINE Seed JP", data: font, weight: 700 }] },
  ).arrayBuffer();
}
