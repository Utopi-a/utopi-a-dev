import bundleAnalyzer from "@next/bundle-analyzer";
import { withSerwist } from "@serwist/turbopack";
import type { NextConfig } from "next";
import { buildSecurityHeaderRoutes } from "./src/security-headers/security-headers";

const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-auth", "postgres"],
  turbopack: {
    resolveAlias: {
      "@better-auth/kysely-adapter": "./stubs/empty-kysely-adapter.mjs",
    },
  },
  images: {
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
