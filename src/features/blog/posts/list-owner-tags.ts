import { count, desc, eq, max, sql } from "drizzle-orm";
import { db } from "@/db";
import { blogPost } from "@/db/schema/blog";
import type { BlogActor } from "@/features/blog/model";

const MAX_OWNER_TAGS = 50;

/** 持ち主の原稿に今付いているタグを、よく使う順に返す。同数なら最近の原稿のタグを先にする。 */
export async function listOwnerTags({ actor }: { actor: BlogActor }): Promise<string[]> {
  const tag = sql<string>`owner_tag`;
  const rows = await db
    .select({ tag })
    .from(blogPost)
    .crossJoinLateral(sql`unnest(${blogPost.tags}) as owner_tag`)
    .where(eq(blogPost.userId, actor.userId))
    .groupBy(tag)
    .orderBy(desc(count()), desc(max(blogPost.updatedAt)), tag)
    .limit(MAX_OWNER_TAGS);
  return rows.map((row) => row.tag);
}
