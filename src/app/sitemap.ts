import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { listPublicPosts } from "@/features/blog/public-posts/public-posts";
import { isMusicPublic } from "@/features/music/is-music-public";
import { siteMetadataConfig } from "@/features/portfolio/site-metadata";

const publicPaths = [
  "",
  "/about",
  "/blog",
  "/work",
  "/gallery",
  "/lab",
  "/lab/utopia",
  "/lab/local-llm",
];

async function listPostEntries(): Promise<MetadataRoute.Sitemap> {
  try {
    const posts = await listPublicPosts();
    return posts.map((post) => ({
      url: `${siteMetadataConfig.siteUrl}/blog/${post.slug}`,
      lastModified: post.updatedAt,
    }));
  } catch {
    // Drizzle のエラーは SQL の引数を持つので、中身はログに出さない
    console.error("[blog] failed to list posts for the sitemap");
    return [];
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // ビルド中に DB を読まないよう、要求ごとに作る
  await connection();
  const paths = isMusicPublic() ? [...publicPaths, "/music"] : publicPaths;
  return [
    ...paths.map((path) => ({ url: `${siteMetadataConfig.siteUrl}${path}` })),
    ...(await listPostEntries()),
  ];
}
