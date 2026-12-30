import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import bundleAnalyzer from "@next/bundle-analyzer";
import { withSerwist } from "@serwist/turbopack";
import type { NextConfig } from "next";
import { buildSecurityHeaderRoutes } from "./src/security-headers/security-headers";

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

// Cubism はモデルから相対パスでテクスチャを読む。配置の異なる旧画像が
// ブラウザに残っていても混在しないよう、配布物一式で同じURLの接頭辞を使う。
const modelDir = "public/utopia-live2d";
const modelHash = createHash("sha256");
for (const name of readdirSync(modelDir, { recursive: true }).sort()) {
  const file = `${modelDir}/${name}`;
  if (statSync(file).isFile()) modelHash.update(name).update(readFileSync(file));
}
const modelPath = `/utopia-live2d/${modelHash.digest("hex").slice(0, 16)}`;

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_UTOPIA_MODEL_PATH: modelPath },
  async rewrites() {
    return [{ source: `${modelPath}/:file*`, destination: "/utopia-live2d/:file*" }];
  },
  serverExternalPackages: ["better-auth", "postgres"],
  turbopack: {
    resolveAlias: {
      "@better-auth/kysely-adapter": "./stubs/empty-kysely-adapter.mjs",
    },
  },
  images: {
    // 変換した画像は /_next/image の cache に数時間残る。取り下げたブログの画像（/blog/media/）が残らないよう、
    // 変換してよいサイト内の画像だけを並べる
    localPatterns: [
      { pathname: "/utopia-avatar.webp", search: "" },
      { pathname: "/utopia-live2d/**", search: "" },
    ],
    // 曲のサムネイルだけを配信元から取得する。転送先で許可範囲の外へ出ないよう、リダイレクトは追わない
    remotePatterns: [
      {
        protocol: "https",
        hostname: "nicovideo.cdn.nimg.jp",
        port: "",
        pathname: "/thumbnails/**",
        search: "",
      },
    ],
    maximumRedirects: 0,
  },
  async headers() {
    return buildSecurityHeaderRoutes();
  },
};

export default withBundleAnalyzer(withSerwist(nextConfig));
