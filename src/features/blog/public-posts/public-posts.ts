import { desc, eq, ilike, or, type SQL, sql } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { db } from "@/db";
import { blogPost, blogRevision } from "@/db/schema/blog";
import type { PublicPost, PublicPostSummary } from "@/features/blog/model";
import { blogSlugSchema } from "@/features/blog/schema";
import { BLOG_PUBLIC_CACHE_TAG } from "./blog-public-cache-tag";

const PUBLIC_CACHE_OPTIONS = { tags: [BLOG_PUBLIC_CACHE_TAG], revalidate: 300 };
const SEARCH_QUERY_MAX_LENGTH = 100;

// 下書きの列は blog_post にあるので、文章は必ず公開中の写し（blog_revision）から読む
const publicColumns = {
  id: blogPost.id,
  kind: blogPost.kind,
  slug: blogPost.slug,
  title: blogRevision.title,
  excerpt: blogRevision.excerpt,
  tags: blogRevision.tags,
  publishedAt: sql`coalesce(${blogPost.publishedAt}, ${blogRevision.createdAt})`.mapWith(
    blogPost.publishedAt,
  ),
  updatedAt:
    sql`coalesce(${blogPost.publishedUpdatedAt}, ${blogPost.publishedAt}, ${blogRevision.createdAt})`.mapWith(
      blogPost.publishedAt,
    ),
};

async function queryPublicSummaries({ where }: { where?: SQL }): Promise<PublicPostSummary[]> {
  const rows = await db
    .select({
      ...publicColumns,
      shortBody: sql<
        string | null
      >`case when ${blogPost.kind} = 'short' then ${blogRevision.body} end`,
    })
    .from(blogPost)
    .innerJoin(blogRevision, eq(blogRevision.id, blogPost.publishedRevisionId))
    .where(where)
    .orderBy(desc(publicColumns.publishedAt), blogPost.id);
  return rows.map((row) => ({
    ...row,
    publishedAt: row.publishedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

/** 公開中の一覧。新しい順。DB を読めないときは例外を投げる（空の一覧と区別するため）。 */
export const listPublicPosts: () => Promise<PublicPostSummary[]> = unstable_cache(
  () => queryPublicSummaries({}),
  ["blog-public-posts"],
  PUBLIC_CACHE_OPTIONS,
);

const getCachedPublicPost = unstable_cache(
  async (slug: string): Promise<PublicPost | null> => {
    const [row] = await db
      .select({
        ...publicColumns,
        body: blogRevision.body,
        assetIds: blogRevision.assetIds,
        productIds: blogRevision.productIds,
      })
      .from(blogPost)
      .innerJoin(blogRevision, eq(blogRevision.id, blogPost.publishedRevisionId))
      .where(eq(blogPost.slug, slug));
    if (!row) return null;
    return {
      ...row,
      publishedAt: row.publishedAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  },
  ["blog-public-post"],
  PUBLIC_CACHE_OPTIONS,
);

/** DB を読めないときは例外を投げる（404 として保存しないため）。 */
export async function getPublicPost({ slug }: { slug: string }): Promise<PublicPost | null> {
  // 存在しえない URL でキャッシュを増やさない
  if (!blogSlugSchema.safeParse(slug).success) return null;
  return getCachedPublicPost(slug);
}

/** 検索語は無数にあるのでキャッシュしない。 */
export async function searchPublicPosts({
  query,
}: {
  query: string;
}): Promise<PublicPostSummary[]> {
  // PostgreSQL の text は NUL を受け付けず、そのまま渡すと検索全体が失敗する
  const text = Array.from(query.replaceAll("\0", "").trim())
    .slice(0, SEARCH_QUERY_MAX_LENGTH)
    .join("");
  if (!text) return [];
  const pattern = `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  return queryPublicSummaries({
    where: or(
      ilike(blogRevision.title, pattern),
      ilike(blogRevision.excerpt, pattern),
      ilike(blogRevision.body, pattern),
      sql`exists (select 1 from unnest(${blogRevision.tags}) as tag where tag ilike ${pattern})`,
    ),
  });
}
