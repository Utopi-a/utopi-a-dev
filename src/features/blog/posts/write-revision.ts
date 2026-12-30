import { and, eq, gt, ne, notExists, or, sql } from "drizzle-orm";
import type { db } from "@/db";
import { blogComment, blogPost, blogProposal, blogRevision } from "@/db/schema/blog";
import { extractReferences } from "@/features/blog/markdown/references";
import type { BlogActor, BlogContent, BlogFailure, BlogResult } from "@/features/blog/model";

export type BlogTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type SavedPost = { postId: string; slug: string; revision: number };

type RevisionOrigin = (typeof blogRevision.$inferSelect)["origin"];

export const postNotFound: BlogFailure = {
  ok: false,
  code: "not-found",
  error: "原稿が見つかりません",
};

export function revisionConflict({ currentRevision }: { currentRevision: number }): BlogFailure {
  return {
    ok: false,
    code: "conflict",
    error: "原稿が別の場所で更新されています。最新の内容を読み直してください。",
    currentRevision,
  };
}

/**
 * 原稿の行をロックして読む。版に紐づく行（公開・メモ・改稿案）を足す処理は、
 * 確かめた版が commit までに進んだり消されたりしないよう、先にこれを呼ぶ。
 */
export async function lockPost({
  tx,
  postId,
  userId,
}: {
  tx: BlogTransaction;
  postId: string;
  userId: string;
}) {
  const [post] = await tx
    .select()
    .from(blogPost)
    .where(and(eq(blogPost.id, postId), eq(blogPost.userId, userId)))
    .for("update");
  return post;
}

export async function insertRevision({
  tx,
  postId,
  number,
  content,
  origin,
}: {
  tx: BlogTransaction;
  postId: string;
  number: number;
  content: BlogContent;
  origin: RevisionOrigin;
}) {
  await tx.insert(blogRevision).values({
    id: crypto.randomUUID(),
    postId,
    number,
    title: content.title,
    excerpt: content.excerpt,
    body: content.body,
    tags: content.tags,
    ...extractReferences({ body: content.body }),
    origin,
  });
}

/** 下書きを次の版に進め、同じ transaction で写しを残す。中身が同じなら版を進めない。 */
export async function writeRevision({
  tx,
  actor,
  postId,
  expectedRevision,
  content,
  origin,
}: {
  tx: BlogTransaction;
  actor: BlogActor;
  postId: string;
  expectedRevision: number;
  content: BlogContent;
  origin: RevisionOrigin;
}): Promise<BlogResult<SavedPost>> {
  const { title, excerpt, body, tags } = content;
  const ownPost = and(eq(blogPost.id, postId), eq(blogPost.userId, actor.userId));
  const [updated] = await tx
    .update(blogPost)
    .set({
      title,
      excerpt,
      body,
      tags,
      revision: sql`${blogPost.revision} + 1`,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        ownPost,
        eq(blogPost.revision, expectedRevision),
        or(
          ne(blogPost.title, title),
          sql`${blogPost.excerpt} is distinct from ${excerpt}`,
          sql`${blogPost.body} is distinct from ${body}`,
          ne(blogPost.tags, tags),
        ),
      ),
    )
    .returning({ slug: blogPost.slug, revision: blogPost.revision });
  if (updated) {
    await insertRevision({ tx, postId, number: updated.revision, content, origin });
    return { ok: true, value: { postId, ...updated } };
  }
  const [current] = await tx
    .select({ slug: blogPost.slug, revision: blogPost.revision })
    .from(blogPost)
    .where(ownPost);
  if (!current) return postNotFound;
  if (current.revision !== expectedRevision) {
    return revisionConflict({ currentRevision: current.revision });
  }
  return { ok: true, value: { postId, ...current } };
}

/**
 * 自動保存のたびに版が増えないよう、直前の写しを消す。
 * 1 版目は createPost が再送かどうかを見分けるのに使うので残す。
 */
export async function dropPreviousAutosave({
  tx,
  postId,
  number,
}: {
  tx: BlogTransaction;
  postId: string;
  number: number;
}) {
  await tx.delete(blogRevision).where(
    and(
      eq(blogRevision.postId, postId),
      eq(blogRevision.number, number),
      gt(blogRevision.number, 1),
      eq(blogRevision.origin, "owner"),
      sql`${blogRevision.createdAt} > now() - interval '10 minutes'`,
      notExists(
        tx
          .select({ id: blogPost.id })
          .from(blogPost)
          .where(eq(blogPost.publishedRevisionId, blogRevision.id)),
      ),
      notExists(
        tx
          .select({ id: blogProposal.id })
          .from(blogProposal)
          .where(and(eq(blogProposal.postId, postId), eq(blogProposal.baseRevision, number))),
      ),
      notExists(
        tx
          .select({ id: blogComment.id })
          .from(blogComment)
          .where(and(eq(blogComment.postId, postId), eq(blogComment.revision, number))),
      ),
    ),
  );
}
