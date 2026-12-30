import { desc, isNull } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { db } from "@/db";
import { blogExternalPost } from "@/db/schema/blog";
import { externalFeeds } from "@/features/blog/external-posts/external-feeds";
import { EXTERNAL_POSTS_CACHE_TAG } from "@/features/blog/external-posts/external-posts-cache-tag";
import { fetchExternalFeed } from "@/features/blog/external-posts/fetch-external-feed";
import type { ExternalPost } from "@/features/blog/model";

export {
  refreshExternalPosts,
  refreshStaleExternalPosts,
} from "@/features/blog/external-posts/refresh-external-posts";

const listStoredPosts = unstable_cache(
  async (): Promise<ExternalPost[]> => {
    const rows = await db
      .select({
        url: blogExternalPost.url,
        source: blogExternalPost.source,
        title: blogExternalPost.title,
        publishedAt: blogExternalPost.publishedAt,
      })
      .from(blogExternalPost)
      .where(isNull(blogExternalPost.hiddenAt))
      .orderBy(desc(blogExternalPost.publishedAt), blogExternalPost.url);
    return rows.map((row) => ({ ...row, publishedAt: row.publishedAt.toISOString() }));
  },
  ["blog-external-posts"],
  { tags: [EXTERNAL_POSTS_CACHE_TAG], revalidate: 300 },
);

const listFeedPosts = unstable_cache(
  async (source: ExternalPost["source"]): Promise<ExternalPost[]> => {
    const feed = externalFeeds.find((candidate) => candidate.source === source);
    return feed ? fetchExternalFeed({ feed }) : [];
  },
  ["blog-external-feed"],
  { revalidate: 3600 },
);

/** Zenn と note の自分の記事。取得や DB に失敗しても例外を投げず、分かる範囲を返す。 */
export async function listExternalPosts(): Promise<ExternalPost[]> {
  try {
    const stored = await listStoredPosts();
    if (stored.length > 0) return stored;
  } catch {
    // Drizzle のエラーは SQL の引数を持つので、中身はログに出さない
    console.error("[blog] failed to read external posts");
  }
  const results = await Promise.allSettled(
    externalFeeds.map(({ source }) => listFeedPosts(source)),
  );
  return results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
}
