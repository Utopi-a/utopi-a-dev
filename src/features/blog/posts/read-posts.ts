import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  blogAgentToken,
  blogComment,
  blogPost,
  blogProposal,
  blogRevision,
} from "@/db/schema/blog";
import { toBlogComment } from "@/features/blog/comments/to-blog-comment";
import { toPlainText } from "@/features/blog/markdown/plain-text";
import type {
  BlogActor,
  BlogContent,
  BlogPostDetail,
  BlogPostSummary,
  BlogResult,
  BlogRevisionSummary,
  OwnerActor,
} from "@/features/blog/model";
import { postNotFound } from "./write-revision";

const LEAD_LENGTH = 80;

function toPublishState({
  post,
  publishedNumber,
}: {
  post: Pick<typeof blogPost.$inferSelect, "publishedAt" | "revision">;
  publishedNumber: number | null;
}) {
  return {
    publishedAt: post.publishedAt?.toISOString() ?? null,
    isPublished: publishedNumber !== null,
    hasUnpublishedChanges: publishedNumber !== null && publishedNumber < post.revision,
  };
}

export async function listPosts({ actor }: { actor: BlogActor }): Promise<BlogPostSummary[]> {
  const rows = await db
    .select({
      id: blogPost.id,
      kind: blogPost.kind,
      slug: blogPost.slug,
      title: blogPost.title,
      // 書き出しにしか使わないので、本文を全部は読まない
      bodyStart: sql<string>`left(coalesce(${blogPost.body}, ''), 1000)`,
      revision: blogPost.revision,
      updatedAt: blogPost.updatedAt,
      publishedAt: blogPost.publishedAt,
      publishedNumber: blogRevision.number,
      openCommentCount: db.$count(
        blogComment,
        and(eq(blogComment.postId, blogPost.id), isNull(blogComment.resolvedAt)),
      ),
      pendingProposalCount: db.$count(
        blogProposal,
        and(eq(blogProposal.postId, blogPost.id), eq(blogProposal.status, "pending")),
      ),
    })
    .from(blogPost)
    .leftJoin(blogRevision, eq(blogRevision.id, blogPost.publishedRevisionId))
    .where(eq(blogPost.userId, actor.userId))
    .orderBy(desc(blogPost.updatedAt), blogPost.id);
  return rows.map(({ bodyStart, publishedNumber, ...post }) => ({
    ...post,
    ...toPublishState({ post, publishedNumber }),
    lead: Array.from(toPlainText({ body: bodyStart }))
      .slice(0, LEAD_LENGTH)
      .join(""),
    updatedAt: post.updatedAt.toISOString(),
  }));
}

export async function getPost({
  actor,
  postId,
}: {
  actor: BlogActor;
  postId: string;
}): Promise<BlogResult<BlogPostDetail>> {
  const [row] = await db
    .select({ post: blogPost, publishedNumber: blogRevision.number })
    .from(blogPost)
    .leftJoin(blogRevision, eq(blogRevision.id, blogPost.publishedRevisionId))
    .where(and(eq(blogPost.id, postId), eq(blogPost.userId, actor.userId)));
  if (!row) return postNotFound;
  const { post, publishedNumber } = row;
  const [comments, proposals] = await Promise.all([
    db
      .select()
      .from(blogComment)
      .where(eq(blogComment.postId, postId))
      .orderBy(asc(blogComment.createdAt), blogComment.id),
    db
      .select({
        id: blogProposal.id,
        baseRevision: blogProposal.baseRevision,
        title: blogProposal.title,
        excerpt: blogProposal.excerpt,
        body: blogProposal.body,
        tags: blogProposal.tags,
        note: blogProposal.note,
        commentIds: blogProposal.commentIds,
        agentName: blogAgentToken.name,
        createdAt: blogProposal.createdAt,
      })
      .from(blogProposal)
      .leftJoin(blogAgentToken, eq(blogAgentToken.id, blogProposal.agentTokenId))
      .where(and(eq(blogProposal.postId, postId), eq(blogProposal.status, "pending")))
      .orderBy(asc(blogProposal.createdAt), blogProposal.id),
  ]);
  return {
    ok: true,
    value: {
      id: post.id,
      kind: post.kind,
      slug: post.slug,
      title: post.title,
      excerpt: post.excerpt ?? "",
      body: post.body ?? "",
      tags: post.tags,
      revision: post.revision,
      updatedAt: post.updatedAt.toISOString(),
      ...toPublishState({ post, publishedNumber }),
      sourcePostId: post.sourcePostId,
      comments: comments.map(toBlogComment),
      proposals: proposals.map((proposal) => ({
        ...proposal,
        createdAt: proposal.createdAt.toISOString(),
      })),
    },
  };
}

export async function listRevisions({
  owner,
  postId,
}: {
  owner: OwnerActor;
  postId: string;
}): Promise<BlogResult<BlogRevisionSummary[]>> {
  const rows = await db
    .select({
      id: blogRevision.id,
      number: blogRevision.number,
      title: blogRevision.title,
      origin: blogRevision.origin,
      createdAt: blogRevision.createdAt,
      publishedRevisionId: blogPost.publishedRevisionId,
    })
    .from(blogRevision)
    .innerJoin(blogPost, eq(blogPost.id, blogRevision.postId))
    .where(and(eq(blogPost.id, postId), eq(blogPost.userId, owner.userId)))
    .orderBy(desc(blogRevision.number));
  // どの原稿にも最新の写しがあるので、0 件は原稿が無いことを表す
  if (rows.length === 0) return postNotFound;
  return {
    ok: true,
    value: rows.map(({ publishedRevisionId, ...revision }) => ({
      ...revision,
      createdAt: revision.createdAt.toISOString(),
      isPublished: revision.id === publishedRevisionId,
    })),
  };
}

const revisionContent = {
  title: blogRevision.title,
  excerpt: blogRevision.excerpt,
  body: blogRevision.body,
  tags: blogRevision.tags,
};

export async function getRevisionContent({
  owner,
  postId,
  revisionId,
}: {
  owner: OwnerActor;
  postId: string;
  revisionId: string;
}): Promise<BlogResult<BlogContent>> {
  const [content] = await db
    .select(revisionContent)
    .from(blogRevision)
    .innerJoin(blogPost, eq(blogPost.id, blogRevision.postId))
    .where(
      and(
        eq(blogRevision.id, revisionId),
        eq(blogPost.id, postId),
        eq(blogPost.userId, owner.userId),
      ),
    );
  if (!content) return { ok: false, code: "not-found", error: "この版は見つかりません" };
  return { ok: true, value: content };
}

export async function getPublishedContent({
  owner,
  postId,
}: {
  owner: OwnerActor;
  postId: string;
}): Promise<BlogResult<BlogContent | null>> {
  const [row] = await db
    .select({ content: revisionContent })
    .from(blogPost)
    .leftJoin(blogRevision, eq(blogRevision.id, blogPost.publishedRevisionId))
    .where(and(eq(blogPost.id, postId), eq(blogPost.userId, owner.userId)));
  return row ? { ok: true, value: row.content } : postNotFound;
}
