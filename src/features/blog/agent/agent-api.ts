import { type Context, Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import { resolveBlogAgent } from "@/features/blog/agent/agent-tokens";
import { uploadAsset } from "@/features/blog/assets/assets";
import { describeError } from "@/features/blog/describe-error";
import type { AgentActor, BlogErrorCode, BlogFailure, PublisherActor } from "@/features/blog/model";
import { findPostIssues } from "@/features/blog/posts/find-post-issues";
import {
  createPost,
  deletePost,
  getPost,
  listPosts,
  publishPost,
  saveDraft,
  withdrawPost,
} from "@/features/blog/posts/posts";
import { listProducts } from "@/features/blog/products/products";
import { createProposal } from "@/features/blog/proposals/proposals";
import { BLOG_PUBLIC_CACHE_TAG } from "@/features/blog/public-posts/blog-public-cache-tag";
import {
  blogContentSchema,
  blogIdSchema,
  blogPostKindSchema,
  blogRevisionNumberSchema,
} from "@/features/blog/schema";
import { readLimitedJson } from "@/features/music/submit-listens/read-limited-json";

const maxJsonBytes = 1024 * 1024;

const statusByCode = {
  unauthenticated: 401,
  forbidden: 403,
  "not-found": 404,
  conflict: 409,
  stale: 409,
  invalid: 400,
  unavailable: 503,
} as const satisfies Record<BlogErrorCode, number>;

const createPostSchema = z.object({
  id: blogIdSchema,
  kind: blogPostKindSchema,
  content: blogContentSchema,
});
const saveDraftSchema = z.object({
  expectedRevision: blogRevisionNumberSchema,
  content: blogContentSchema,
});
const createProposalSchema = z.object({
  baseRevision: blogRevisionNumberSchema,
  content: blogContentSchema,
  note: z.string().trim().min(1).max(5000),
  commentIds: z.array(blogIdSchema).max(100),
});
const publicationSchema = z.object({ expectedRevision: blogRevisionNumberSchema });
const deletePostSchema = publicationSchema.extend({ confirmDelete: z.literal(true) });

type AgentEnv = { Variables: { agent: AgentActor } };
type PublisherEnv = { Variables: { agent: AgentActor; publisher: PublisherActor } };

const postNotFound: BlogFailure = {
  ok: false,
  code: "not-found",
  error: "記事が見つかりません。",
};

function respondFailure({ c, failure }: { c: Context; failure: BlogFailure }) {
  const { code, error, currentRevision } = failure;
  return c.json({ code, error, currentRevision }, statusByCode[code]);
}

async function readBody<Schema extends z.ZodType>({
  c,
  schema,
}: {
  c: Context;
  schema: Schema;
}): Promise<{ ok: true; value: z.output<Schema> } | { ok: false; response: Response }> {
  const json = await readLimitedJson({ request: c.req.raw, maxBytes: maxJsonBytes });
  if (!json.ok) {
    const error =
      json.code === 413 ? "本文が大きすぎます。1MB までです。" : "JSON を読み取れません。";
    return { ok: false, response: c.json({ code: "invalid", error }, json.code) };
  }
  const parsed = schema.safeParse(json.body);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")))];
    return {
      ok: false,
      response: respondFailure({
        c,
        failure: {
          ok: false,
          code: "invalid",
          error: `入力が正しくありません（${fields.join("、")}）。`,
        },
      }),
    };
  }
  return { ok: true, value: parsed.data };
}

async function findPost({ c }: { c: Context<AgentEnv> }) {
  const id = blogIdSchema.safeParse(c.req.param("id"));
  if (!id.success) return postNotFound;
  return getPost({ actor: c.get("agent"), postId: id.data });
}

/** 公開を許可していない接続には、操作があることも知らせない。 */
const requirePublisher = createMiddleware<PublisherEnv>(async (c, next) => {
  const agent = c.get("agent");
  if (agent.canPublish !== true) return c.notFound();
  c.set("publisher", { ...agent, canPublish: true });
  await next();
});

/**
 * エージェントが使う API。公開・取り下げ・削除は、持ち主が許可した接続だけが使える。接続の管理は置かない。
 */
export const agentApi = new Hono<AgentEnv>().basePath("/api/blog/agent");

agentApi.onError((error, c) => {
  console.error("ブログのエージェント API で失敗しました", describeError({ error }));
  return respondFailure({
    c,
    failure: {
      ok: false,
      code: "unavailable",
      error: "処理できませんでした。少し待ってからやり直してください。",
    },
  });
});

agentApi.notFound((c) => c.json({ code: "not-found", error: "この操作はありません。" }, 404));

agentApi.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "private, no-store");
});

agentApi.use("*", async (c, next) => {
  const agent = await resolveBlogAgent({ request: c.req.raw });
  if (!agent.ok) return respondFailure({ c, failure: agent });
  c.set("agent", agent.value);
  await next();
});

agentApi.get("/me", (c) => c.json({ connectionId: c.get("agent").tokenId }));

agentApi.get("/posts", async (c) => c.json({ posts: await listPosts({ actor: c.get("agent") }) }));

agentApi.post("/posts", async (c) => {
  const body = await readBody({ c, schema: createPostSchema });
  if (!body.ok) return body.response;
  const saved = await createPost({ actor: c.get("agent"), ...body.value });
  return saved.ok ? c.json({ saved: saved.value }) : respondFailure({ c, failure: saved });
});

agentApi.get("/posts/:id", async (c) => {
  const post = await findPost({ c });
  return post.ok ? c.json({ post: post.value }) : respondFailure({ c, failure: post });
});

agentApi.put("/posts/:id/draft", async (c) => {
  const id = blogIdSchema.safeParse(c.req.param("id"));
  if (!id.success) return respondFailure({ c, failure: postNotFound });
  const body = await readBody({ c, schema: saveDraftSchema });
  if (!body.ok) return body.response;
  const saved = await saveDraft({ actor: c.get("agent"), postId: id.data, ...body.value });
  return saved.ok ? c.json({ saved: saved.value }) : respondFailure({ c, failure: saved });
});

agentApi.post("/posts/:id/publish", requirePublisher, async (c) => {
  const id = blogIdSchema.safeParse(c.req.param("id"));
  if (!id.success) return respondFailure({ c, failure: postNotFound });
  const body = await readBody({ c, schema: publicationSchema });
  if (!body.ok) return body.response;
  const { expectedRevision } = body.value;
  const saved = await publishPost({ owner: c.get("publisher"), postId: id.data, expectedRevision });
  if (!saved.ok) return respondFailure({ c, failure: saved });
  revalidateTag(BLOG_PUBLIC_CACHE_TAG, { expire: 0 });
  return c.json({ saved: saved.value });
});

agentApi.post("/posts/:id/withdraw", requirePublisher, async (c) => {
  const id = blogIdSchema.safeParse(c.req.param("id"));
  if (!id.success) return respondFailure({ c, failure: postNotFound });
  const body = await readBody({ c, schema: publicationSchema });
  if (!body.ok) return body.response;
  const { expectedRevision } = body.value;
  const saved = await withdrawPost({
    owner: c.get("publisher"),
    postId: id.data,
    expectedRevision,
  });
  if (!saved.ok) return respondFailure({ c, failure: saved });
  revalidateTag(BLOG_PUBLIC_CACHE_TAG, { expire: 0 });
  return c.json({ saved: saved.value });
});

agentApi.delete("/posts/:id", requirePublisher, async (c) => {
  const id = blogIdSchema.safeParse(c.req.param("id"));
  if (!id.success) return respondFailure({ c, failure: postNotFound });
  const body = await readBody({ c, schema: deletePostSchema });
  if (!body.ok) return body.response;
  const deleted = await deletePost({
    owner: c.get("publisher"),
    postId: id.data,
    expectedRevision: body.value.expectedRevision,
    expectedPublished: false,
  });
  if (!deleted.ok) return respondFailure({ c, failure: deleted });
  revalidateTag(BLOG_PUBLIC_CACHE_TAG, { expire: 0 });
  return c.json({ deleted: { postId: id.data } });
});

agentApi.post("/posts/:id/proposals", async (c) => {
  const id = blogIdSchema.safeParse(c.req.param("id"));
  if (!id.success) return respondFailure({ c, failure: postNotFound });
  const body = await readBody({ c, schema: createProposalSchema });
  if (!body.ok) return body.response;
  const proposal = await createProposal({ agent: c.get("agent"), postId: id.data, ...body.value });
  return proposal.ok ? c.json(proposal.value) : respondFailure({ c, failure: proposal });
});

agentApi.get("/posts/:id/comments", async (c) => {
  const post = await findPost({ c });
  if (!post.ok) return respondFailure({ c, failure: post });
  return c.json({ revision: post.value.revision, comments: post.value.comments });
});

agentApi.get("/posts/:id/check", async (c) => {
  const post = await findPost({ c });
  if (!post.ok) return respondFailure({ c, failure: post });
  const { kind, title, excerpt, body, tags, revision } = post.value;
  const issues = await findPostIssues({
    userId: c.get("agent").userId,
    kind,
    content: { title, excerpt, body, tags },
  });
  return c.json({ revision, issues });
});

agentApi.post("/assets", async (c) => {
  const form = await c.req.raw.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return respondFailure({
      c,
      failure: { ok: false, code: "invalid", error: "file に画像を 1 つ入れてください。" },
    });
  }
  const asset = await uploadAsset({ actor: c.get("agent"), file });
  return asset.ok ? c.json({ asset: asset.value }) : respondFailure({ c, failure: asset });
});

agentApi.get("/products", async (c) =>
  c.json({ products: await listProducts({ userId: c.get("agent").userId }) }),
);
