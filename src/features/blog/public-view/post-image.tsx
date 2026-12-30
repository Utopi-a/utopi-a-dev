import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { siteMetadataConfig } from "@/features/portfolio/site-metadata";
import { layoutPostTitle } from "./post-image-title";

export const postImageSize = { width: 1200, height: 630 };

/**
 * 和文フォントは数 MB あるので、題名に使う字だけを Google Fonts から取る。
 * 古いブラウザ向けの応答が返る既定の User-Agent なら、描画側が読める TrueType になる。
 */
async function loadTitleFont({ text }: { text: string }) {
  const signal = AbortSignal.timeout(4_000);
  const cssUrl = new URL("https://fonts.googleapis.com/css2?family=LINE+Seed+JP:wght@700");
  cssUrl.searchParams.set("text", [...new Set(text)].join(""));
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

/** 字が欠けた画像を配らないよう、フォントの取得失敗は呼び出し側に伝える。 */
export async function renderPostImage({ title }: { title: string }): Promise<ArrayBuffer> {
  const { lines, fontSize } = layoutPostTitle({ title });
  const { applicationName, creator } = siteMetadataConfig;
  const [font, avatar] = await Promise.all([
    loadTitleFont({ text: lines.join("") + creator + applicationName }),
    readFile(join(process.cwd(), "public/icons/site-icon-180.png")),
  ]);
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        width: "100%",
        height: "100%",
        padding: "0 88px",
        backgroundColor: "#f9f8fc",
        color: "#201e29",
        fontFamily: "LINE Seed JP",
        fontWeight: 700,
      }}
    >
      {lines.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 同じ行を含む静止画を一度だけ描く
        <div key={i} style={{ display: "flex", fontSize, lineHeight: 1.26, whiteSpace: "nowrap" }}>
          {line}
        </div>
      ))}
      <div style={{ display: "flex", alignItems: "center", marginTop: 50, fontSize: 34 }}>
        {/* biome-ignore lint/performance/noImgElement: ImageResponse が PNG に描くため next/image は使えない */}
        <img
          src={`data:image/png;base64,${avatar.toString("base64")}`}
          width={76}
          height={76}
          alt=""
          style={{ borderRadius: 38, marginRight: 20 }}
        />
        {creator}
        <span style={{ marginLeft: 24, color: "#756f85", fontSize: 32 }}>{applicationName}</span>
      </div>
    </div>,
    { ...postImageSize, fonts: [{ name: "LINE Seed JP", data: font, weight: 700 }] },
  ).arrayBuffer();
}
