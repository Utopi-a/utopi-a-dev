import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { blogComment, blogPost } from "@/db/schema/blog";
import { splitBlocks } from "@/features/blog/markdown/split-blocks";
import type { BlogComment, BlogResult, OwnerActor } from "@/features/blog/model";
import { lockPost, postNotFound, revisionConflict } from "@/features/blog/posts/write-revision";
import { toBlogComment } from "./to-blog-comment";

/** 見ていた版の段落に付けるため、expectedRevision が現在の版と違えば conflict を返す。 */
export async function addComment({
  owner,
  postId,
  expectedRevision,
  blockIndex,
  body,
}: {
  owner: OwnerActor;
  postId: string;
  expectedRevision: number;
  blockIndex: number | null;
  body: string;
}): Promise<BlogResult<BlogComment>> {
  return db.transaction(async (tx) => {
    const post = await lockPost({ tx, postId, userId: owner.userId });
    if (!post) return postNotFound;
    if (post.revision !== expectedRevision) {
      return revisionConflict({ currentRevision: post.revision });
    }
    let quote = "";
    if (blockIndex !== null) {
      const block = splitBlocks({ body: post.body ?? "" }).find(
        ({ index }) => index === blockIndex,
      );
      if (!block) return { ok: false, code: "invalid", error: "メモを付ける段落が見つかりません" };
      quote = block.source;
    }
    const [comment] = await tx
      .insert(blogComment)
      .values({
        id: crypto.randomUUID(),
        postId,
        revision: post.revision,
        blockIndex,
        quote,
        body,
      })
      .returning();
    return { ok: true, value: toBlogComment(comment) };
  });
}

export async function setCommentResolved({
  owner,
  commentId,
  resolved,
}: {
  owner: OwnerActor;
  commentId: string;
  resolved: boolean;
}): Promise<BlogResult<null>> {
  const ownPostIds = db
    .select({ id: blogPost.id })
    .from(blogPost)
    .where(eq(blogPost.userId, owner.userId));
  const updated = await db
    .update(blogComment)
    .set({ resolvedAt: resolved ? sql`coalesce(${blogComment.resolvedAt}, now())` : null })
    .where(and(eq(blogComment.id, commentId), inArray(blogComment.postId, ownPostIds)))
    .returning({ id: blogComment.id });
  if (updated.length === 0) {
    return { ok: false, code: "not-found", error: "修正メモが見つかりません" };
  }
  return { ok: true, value: null };
}
