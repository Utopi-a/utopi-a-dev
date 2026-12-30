"use server";

import { updateTag } from "next/cache";
import { z } from "zod";
import { addComment, setCommentResolved } from "@/features/blog/comments/comments";
import { describeError } from "@/features/blog/describe-error";
import type {
  BlogComment,
  BlogContent,
  BlogPostDetail,
  BlogResult,
  BlogRevisionSummary,
  OwnerActor,
} from "@/features/blog/model";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";
import {
  changeSlug,
  createPost,
  deletePost,
  expandShort,
  getPost,
  getPublishedContent,
  getRevisionContent,
  listRevisions,
  publishPost,
  publishShort,
  restoreRevision,
  type SavedPost,
  saveDraft,
  undoPublish,
  withdrawPost,
} from "@/features/blog/posts/posts";
import { acceptProposal, rejectProposal } from "@/features/blog/proposals/proposals";
import { BLOG_PUBLIC_CACHE_TAG } from "@/features/blog/public-posts/blog-public-cache-tag";
import {
  blogContentSchema,
  blogIdSchema,
  blogPostKindSchema,
  blogRevisionNumberSchema,
  blogSlugSchema,
} from "@/features/blog/schema";

type ActionInput<Store extends (options: never) => unknown> = Omit<
  Parameters<Store>[0],
  "owner" | "actor"
>;

const instructionSchema = z.string().trim().min(1).max(5_000);
const postIdInput = z.object({ postId: blogIdSchema });

async function runOwnerAction<Input, Value>({
  name,
  schema,
  input,
  run,
}: {
  name: string;
  schema: z.ZodType<Input>;
  input: unknown;
  run: (options: { owner: OwnerActor; input: Input }) => Promise<BlogResult<Value>>;
}): Promise<BlogResult<Value>> {
  try {
    const owner = await resolveBlogOwner();
    if (!owner.ok) return owner;
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, code: "invalid", error: "入力内容を確認してください" };
    }
    return await run({ owner: owner.value, input: parsed.data });
  } catch (error) {
    console.error("ブログの操作に失敗しました", {
      action: name,
      reason: describeError({ error }),
    });
    return {
      ok: false,
      code: "unavailable",
      error: "処理できませんでした。時間をおいてやり直してください。",
    };
  }
}

export async function getPostAction(
  input: ActionInput<typeof getPost>,
): Promise<BlogResult<BlogPostDetail>> {
  return runOwnerAction({
    name: "getPost",
    schema: postIdInput,
    input,
    run: ({ owner, input }) => getPost({ actor: owner, ...input }),
  });
}

export async function createPostAction(
  input: ActionInput<typeof createPost>,
): Promise<BlogResult<SavedPost>> {
  return runOwnerAction({
    name: "createPost",
    schema: z.object({
      id: blogIdSchema,
      kind: blogPostKindSchema,
      content: blogContentSchema,
      sourcePostId: blogIdSchema.optional(),
    }),
    input,
    run: ({ owner, input }) => createPost({ actor: owner, ...input }),
  });
}

export async function saveDraftAction(
  input: ActionInput<typeof saveDraft>,
): Promise<BlogResult<SavedPost>> {
  return runOwnerAction({
    name: "saveDraft",
    schema: postIdInput.extend({
      expectedRevision: blogRevisionNumberSchema,
      content: blogContentSchema,
    }),
    input,
    run: ({ owner, input }) => saveDraft({ actor: owner, ...input }),
  });
}

export async function changeSlugAction(
  input: ActionInput<typeof changeSlug>,
): Promise<BlogResult<SavedPost>> {
  return runOwnerAction({
    name: "changeSlug",
    schema: postIdInput.extend({ slug: blogSlugSchema }),
    input,
    run: ({ owner, input }) => changeSlug({ owner, ...input }),
  });
}

export async function publishPostAction(
  input: ActionInput<typeof publishPost>,
): Promise<BlogResult<SavedPost>> {
  const result = await runOwnerAction({
    name: "publishPost",
    schema: postIdInput.extend({ expectedRevision: blogRevisionNumberSchema }),
    input,
    run: ({ owner, input }) => publishPost({ owner, ...input }),
  });
  if (result.ok) updateTag(BLOG_PUBLIC_CACHE_TAG);
  return result;
}

export async function quickPublishAction(
  input: ActionInput<typeof publishShort>,
): Promise<BlogResult<SavedPost>> {
  const result = await runOwnerAction({
    name: "quickPublish",
    schema: z.object({
      id: blogIdSchema,
      body: blogContentSchema.shape.body,
      unconfirmedBodies: z.array(blogContentSchema.shape.body).optional(),
    }),
    input,
    run: ({ owner, input }) => publishShort({ owner, ...input }),
  });
  if (result.ok) updateTag(BLOG_PUBLIC_CACHE_TAG);
  return result;
}

export async function withdrawPostAction(
  input: ActionInput<typeof withdrawPost>,
): Promise<BlogResult<SavedPost>> {
  const result = await runOwnerAction({
    name: "withdrawPost",
    schema: postIdInput.extend({ expectedRevision: blogRevisionNumberSchema }),
    input,
    run: ({ owner, input }) => withdrawPost({ owner, ...input }),
  });
  if (result.ok) updateTag(BLOG_PUBLIC_CACHE_TAG);
  return result;
}

export async function undoPublishAction(
  input: ActionInput<typeof undoPublish>,
): Promise<BlogResult<SavedPost>> {
  const result = await runOwnerAction({
    name: "undoPublish",
    schema: postIdInput.extend({ publishedRevision: blogRevisionNumberSchema }),
    input,
    run: ({ owner, input }) => undoPublish({ owner, ...input }),
  });
  if (result.ok) updateTag(BLOG_PUBLIC_CACHE_TAG);
  return result;
}

export async function deletePostAction(
  input: ActionInput<typeof deletePost>,
): Promise<BlogResult<null>> {
  const result = await runOwnerAction({
    name: "deletePost",
    schema: postIdInput.extend({
      expectedRevision: blogRevisionNumberSchema,
      expectedPublished: z.literal(false),
    }),
    input,
    run: ({ owner, input }) => deletePost({ owner, ...input }),
  });
  if (result.ok) updateTag(BLOG_PUBLIC_CACHE_TAG);
  return result;
}

export async function listRevisionsAction(
  input: ActionInput<typeof listRevisions>,
): Promise<BlogResult<BlogRevisionSummary[]>> {
  return runOwnerAction({
    name: "listRevisions",
    schema: postIdInput,
    input,
    run: ({ owner, input }) => listRevisions({ owner, ...input }),
  });
}

export async function getRevisionContentAction(
  input: ActionInput<typeof getRevisionContent>,
): Promise<BlogResult<BlogContent>> {
  return runOwnerAction({
    name: "getRevisionContent",
    schema: postIdInput.extend({ revisionId: blogIdSchema }),
    input,
    run: ({ owner, input }) => getRevisionContent({ owner, ...input }),
  });
}

export async function getPublishedContentAction(
  input: ActionInput<typeof getPublishedContent>,
): Promise<BlogResult<BlogContent | null>> {
  return runOwnerAction({
    name: "getPublishedContent",
    schema: postIdInput,
    input,
    run: ({ owner, input }) => getPublishedContent({ owner, ...input }),
  });
}

export async function restoreRevisionAction(
  input: ActionInput<typeof restoreRevision>,
): Promise<BlogResult<SavedPost>> {
  return runOwnerAction({
    name: "restoreRevision",
    schema: postIdInput.extend({
      revisionId: blogIdSchema,
      expectedRevision: blogRevisionNumberSchema,
    }),
    input,
    run: ({ owner, input }) => restoreRevision({ owner, ...input }),
  });
}

export async function expandShortAction(
  input: ActionInput<typeof expandShort>,
): Promise<BlogResult<SavedPost>> {
  return runOwnerAction({
    name: "expandShort",
    schema: postIdInput.extend({ id: blogIdSchema, request: instructionSchema }),
    input,
    run: ({ owner, input }) => expandShort({ owner, ...input }),
  });
}

export async function addCommentAction(
  input: ActionInput<typeof addComment>,
): Promise<BlogResult<BlogComment>> {
  return runOwnerAction({
    name: "addComment",
    schema: postIdInput.extend({
      expectedRevision: blogRevisionNumberSchema,
      blockIndex: z.number().int().nonnegative().nullable(),
      body: instructionSchema,
    }),
    input,
    run: ({ owner, input }) => addComment({ owner, ...input }),
  });
}

export async function setCommentResolvedAction(
  input: ActionInput<typeof setCommentResolved>,
): Promise<BlogResult<null>> {
  return runOwnerAction({
    name: "setCommentResolved",
    schema: z.object({ commentId: blogIdSchema, resolved: z.boolean() }),
    input,
    run: ({ owner, input }) => setCommentResolved({ owner, ...input }),
  });
}

export async function acceptProposalAction(
  input: ActionInput<typeof acceptProposal>,
): Promise<BlogResult<{ revision: number }>> {
  return runOwnerAction({
    name: "acceptProposal",
    schema: z.object({
      proposalId: blogIdSchema,
      expectedRevision: blogRevisionNumberSchema,
      replaceNewerDraft: z.boolean(),
    }),
    input,
    run: ({ owner, input }) => acceptProposal({ owner, ...input }),
  });
}

export async function rejectProposalAction(
  input: ActionInput<typeof rejectProposal>,
): Promise<BlogResult<null>> {
  return runOwnerAction({
    name: "rejectProposal",
    schema: z.object({ proposalId: blogIdSchema }),
    input,
    run: ({ owner, input }) => rejectProposal({ owner, ...input }),
  });
}
