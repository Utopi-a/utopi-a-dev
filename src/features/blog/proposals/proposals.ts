import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { blogComment, blogPost, blogProposal } from "@/db/schema/blog";
import type {
  AgentActor,
  BlogContent,
  BlogFailure,
  BlogResult,
  OwnerActor,
} from "@/features/blog/model";
import {
  lockPost,
  postNotFound,
  revisionConflict,
  writeRevision,
} from "@/features/blog/posts/write-revision";

const proposalNotFound: BlogFailure = {
  ok: false,
  code: "not-found",
  error: "改稿案が見つかりません",
};

function alreadyDecided({ currentRevision }: { currentRevision: number }): BlogFailure {
  return {
    ok: false,
    code: "conflict",
    error: "この改稿案はすでに採否が決まっています",
    currentRevision,
  };
}

async function findProposal({ owner, proposalId }: { owner: OwnerActor; proposalId: string }) {
  const [row] = await db
    .select({ proposal: blogProposal, currentRevision: blogPost.revision })
    .from(blogProposal)
    .innerJoin(blogPost, eq(blogPost.id, blogProposal.postId))
    .where(and(eq(blogProposal.id, proposalId), eq(blogPost.userId, owner.userId)));
  return row;
}

export async function createProposal({
  agent,
  postId,
  baseRevision,
  content,
  note,
  commentIds,
}: {
  agent: AgentActor;
  postId: string;
  baseRevision: number;
  content: BlogContent;
  note: string;
  commentIds: string[];
}): Promise<BlogResult<{ proposalId: string }>> {
  return db.transaction(async (tx) => {
    const post = await lockPost({ tx, postId, userId: agent.userId });
    if (!post) return postNotFound;
    if (baseRevision < post.revision) {
      return {
        ok: false,
        code: "stale",
        error: "原稿が更新されています。最新の版を読み直してから改稿案を作ってください。",
        currentRevision: post.revision,
      };
    }
    if (baseRevision > post.revision) {
      return {
        ok: false,
        code: "invalid",
        error: "元にした版がありません",
        currentRevision: post.revision,
      };
    }
    const proposalId = crypto.randomUUID();
    await tx.insert(blogProposal).values({
      id: proposalId,
      postId,
      agentTokenId: agent.tokenId,
      baseRevision,
      title: content.title,
      excerpt: content.excerpt,
      body: content.body,
      tags: content.tags,
      note,
      commentIds,
    });
    return { ok: true, value: { proposalId } };
  });
}

/**
 * 改稿案を下書きに反映する。持ち主が見ていた差分と同じ下書きにだけ反映するため、
 * expectedRevision が現在の版と違えば conflict、案の元の版が古ければ stale を返す。
 * 新しい下書きとの差分を見たうえで反映するときだけ replaceNewerDraft を true にする。
 */
export async function acceptProposal({
  owner,
  proposalId,
  expectedRevision,
  replaceNewerDraft,
}: {
  owner: OwnerActor;
  proposalId: string;
  expectedRevision: number;
  replaceNewerDraft: boolean;
}): Promise<BlogResult<{ revision: number }>> {
  const found = await findProposal({ owner, proposalId });
  if (!found) return proposalNotFound;
  const { postId, baseRevision } = found.proposal;
  return db.transaction(async (tx) => {
    const post = await lockPost({ tx, postId, userId: owner.userId });
    if (!post) return postNotFound;
    const currentRevision = post.revision;
    if (currentRevision !== expectedRevision) return revisionConflict({ currentRevision });
    if (baseRevision < currentRevision && !replaceNewerDraft) {
      return {
        ok: false,
        code: "stale",
        error:
          "改稿案ができたあとに下書きが更新されています。今の下書きとの差分を確かめてください。",
        currentRevision,
      };
    }
    const [accepted] = await tx
      .update(blogProposal)
      .set({ status: "accepted", decidedAt: sql`now()` })
      .where(and(eq(blogProposal.id, proposalId), eq(blogProposal.status, "pending")))
      .returning();
    if (!accepted) return alreadyDecided({ currentRevision });

    const { title, excerpt, body, tags } = accepted;
    const saved = await writeRevision({
      tx,
      actor: owner,
      postId,
      expectedRevision,
      content: { title, excerpt, body, tags },
      origin: "proposal",
    });
    // 上で行をロックして版を確かめたので失敗しない。失敗したまま返すと accepted だけが commit される
    if (!saved.ok) throw new Error("改稿案を下書きに反映できませんでした");
    await tx
      .update(blogComment)
      .set({ resolvedAt: sql`now()` })
      .where(
        and(
          eq(blogComment.postId, postId),
          inArray(blogComment.id, accepted.commentIds),
          isNull(blogComment.resolvedAt),
        ),
      );
    return { ok: true, value: { revision: saved.value.revision } };
  });
}

export async function rejectProposal({
  owner,
  proposalId,
}: {
  owner: OwnerActor;
  proposalId: string;
}): Promise<BlogResult<null>> {
  const found = await findProposal({ owner, proposalId });
  if (!found) return proposalNotFound;
  const [rejected] = await db
    .update(blogProposal)
    .set({
      status: "rejected",
      decidedAt: sql`coalesce(${blogProposal.decidedAt}, now())`,
    })
    .where(
      and(eq(blogProposal.id, proposalId), inArray(blogProposal.status, ["pending", "rejected"])),
    )
    .returning({ id: blogProposal.id });
  if (!rejected) return alreadyDecided({ currentRevision: found.currentRevision });
  return { ok: true, value: null };
}
