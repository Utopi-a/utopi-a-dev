import { and, eq, gte, isNotNull, isNull, lt, ne, notInArray, or, sql } from "drizzle-orm";
import { revalidateTag } from "next/cache";
import { db } from "@/db";
import { blogExternalFeed, blogExternalPost } from "@/db/schema/blog";
import { type ExternalFeed, externalFeeds } from "@/features/blog/external-posts/external-feeds";
import { EXTERNAL_POSTS_CACHE_TAG } from "@/features/blog/external-posts/external-posts-cache-tag";
import { fetchExternalFeed } from "@/features/blog/external-posts/fetch-external-feed";
import type { ExternalPost } from "@/features/blog/model";

const STALE_AFTER_MS = 6 * 60 * 60 * 1000;

type RefreshResult = { source: ExternalPost["source"]; status: "changed" | "unchanged" | "failed" };

async function storePosts({
  source,
  posts,
}: {
  source: ExternalPost["source"];
  posts: ExternalPost[];
}) {
  const now = new Date();
  const oldest = new Date(Math.min(...posts.map((post) => Date.parse(post.publishedAt))));
  return db.transaction(async (tx) => {
    const upserted = await tx
      .insert(blogExternalPost)
      .values(posts.map((post) => ({ ...post, publishedAt: new Date(post.publishedAt) })))
      .onConflictDoUpdate({
        target: blogExternalPost.url,
        set: {
          title: sql`excluded.title`,
          publishedAt: sql`excluded.published_at`,
          hiddenAt: null,
        },
        setWhere: or(
          ne(blogExternalPost.title, sql`excluded.title`),
          ne(blogExternalPost.publishedAt, sql`excluded.published_at`),
          isNotNull(blogExternalPost.hiddenAt),
        ),
      })
      .returning({ url: blogExternalPost.url });
    // feed は新しい記事だけを載せるので、載っている最古の記事より前のものは消えたと判断できない
    const hidden = await tx
      .update(blogExternalPost)
      .set({ hiddenAt: now })
      .where(
        and(
          eq(blogExternalPost.source, source),
          gte(blogExternalPost.publishedAt, oldest),
          isNull(blogExternalPost.hiddenAt),
          notInArray(
            blogExternalPost.url,
            posts.map((post) => post.url),
          ),
        ),
      )
      .returning({ url: blogExternalPost.url });
    await tx
      .update(blogExternalFeed)
      .set({ succeededAt: now })
      .where(eq(blogExternalFeed.source, source));
    return upserted.length + hidden.length > 0;
  });
}

async function refreshFeed({ feed }: { feed: ExternalFeed }): Promise<RefreshResult> {
  const { source } = feed;
  let posts: ExternalPost[];
  try {
    posts = await fetchExternalFeed({ feed });
  } catch {
    console.error(`[blog] failed to fetch the ${source} feed`);
    return { source, status: "failed" };
  }
  return { source, status: (await storePosts({ source, posts })) ? "changed" : "unchanged" };
}

/** 更新の担当を 1 つの要求に絞る。checked_at を先に進めた要求だけが行を受け取る。 */
async function claimFeed({ feed, staleBefore }: { feed: ExternalFeed; staleBefore?: Date }) {
  const checkedAt = new Date();
  const claimed = await db
    .insert(blogExternalFeed)
    .values({ source: feed.source, checkedAt })
    .onConflictDoUpdate({
      target: blogExternalFeed.source,
      set: { checkedAt },
      setWhere: staleBefore && lt(blogExternalFeed.checkedAt, staleBefore),
    })
    .returning({ source: blogExternalFeed.source });
  return claimed.length > 0;
}

async function refresh({ staleBefore }: { staleBefore?: Date }): Promise<RefreshResult[]> {
  const results = await Promise.all(
    externalFeeds.map(async (feed) =>
      (await claimFeed({ feed, staleBefore })) ? await refreshFeed({ feed }) : null,
    ),
  );
  const refreshed = results.filter((result) => result !== null);
  if (refreshed.some(({ status }) => status === "changed")) {
    revalidateTag(EXTERNAL_POSTS_CACHE_TAG, { expire: 0 });
  }
  return refreshed;
}

/** 取得に失敗した配信元は failed を返し、保存済みの記事を変えない。DB の失敗は例外を投げる。 */
export function refreshExternalPosts() {
  return refresh({});
}

export function refreshStaleExternalPosts() {
  return refresh({ staleBefore: new Date(Date.now() - STALE_AFTER_MS) });
}
