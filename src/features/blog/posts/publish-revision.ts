import { and, eq, sql } from "drizzle-orm";
import { blogPost, blogRevision } from "@/db/schema/blog";
import type { BlogContent, BlogFailure, BlogPostKind } from "@/features/blog/model";
import { findPostIssues } from "./find-post-issues";
import type { BlogTransaction } from "./write-revision";

export async function findPublishError({
  tx,
  userId,
  kind,
  content,
}: {
  tx: BlogTransaction;
  userId: string;
  kind: BlogPostKind;
  content: BlogContent;
}): Promise<BlogFailure | null> {
  const issues = await findPostIssues({ userId, kind, content, database: tx });
  const issue = issues.find(({ level }) => level === "error");
  return issue ? { ok: false, code: "invalid", error: issue.message } : null;
}

export async function publishRevision({
  tx,
  postId,
  number,
}: {
  tx: BlogTransaction;
  postId: string;
  number: number;
}) {
  const [revision] = await tx
    .select({ id: blogRevision.id })
    .from(blogRevision)
    .where(and(eq(blogRevision.postId, postId), eq(blogRevision.number, number)));
  if (!revision) throw new Error("最新の版の写しがありません");
  await tx
    .update(blogPost)
    .set({
      publishedRevisionId: revision.id,
      publishedAt: sql`coalesce(${blogPost.publishedAt}, now())`,
      publishedUpdatedAt: sql`now()`,
    })
    // 公開済みの版の再送で更新日時を動かさない
    .where(
      and(
        eq(blogPost.id, postId),
        sql`${blogPost.publishedRevisionId} is distinct from ${revision.id}`,
      ),
    );
}
