import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { inspect } from "node:util";
import postgres from "postgres";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlogContent, BlogResult } from "@/features/blog/model";

const sessionState = vi.hoisted(() => ({
  current: null as null | { id: string; email: string; emailVerified: boolean },
}));

vi.mock("@/features/auth/get-session/get-session", () => ({
  getSession: async () => (sessionState.current ? { user: sessionState.current } : null),
}));

const revalidateTag = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({
  revalidateTag,
  unstable_cache: <T>(fn: T) => fn,
  updateTag: () => {},
}));

const databaseName = `blog_agent_integration_${crypto.randomUUID().replaceAll("-", "")}`;
const owner = { id: "blog-owner", email: "owner@blog-integration.invalid", emailVerified: true };
const visitor = {
  id: "blog-visitor",
  email: "visitor@blog-integration.invalid",
  emailVerified: true,
};
const cliPath = path.resolve(import.meta.dirname, "blog.mjs");

let admin: ReturnType<typeof postgres> | undefined;
let sql: ReturnType<typeof postgres>;
let databaseCreated = false;
let getDb: typeof import("@/db").getDb | undefined;
let agentApi: typeof import("@/features/blog/agent/agent-api").agentApi;
let approveAgent: typeof import("@/features/blog/agent/agent-tokens").approveAgent;
let actions: typeof import("@/features/blog/agent/connection-actions");
let resolveBlogOwner: typeof import("@/features/blog/owner/resolve-blog-owner").resolveBlogOwner;
let posts: typeof import("@/features/blog/posts/posts");
let comments: typeof import("@/features/blog/comments/comments");
let proposals: typeof import("@/features/blog/proposals/proposals");
let publicPosts: typeof import("@/features/blog/public-posts/public-posts");
let server: Server | undefined;
let origin: string;
let workDir: string;

function hashOf(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function listen(target: Server) {
  return new Promise<string>((resolve) => {
    target.listen(0, "127.0.0.1", () =>
      resolve(`http://127.0.0.1:${(target.address() as AddressInfo).port}`),
    );
  });
}

async function forwardToApi(incoming: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of incoming) chunks.push(chunk);
  return agentApi.fetch(
    new Request(`${origin}${incoming.url}`, {
      method: incoming.method,
      headers: incoming.headers as Record<string, string>,
      body: chunks.length > 0 ? Buffer.concat(chunks) : undefined,
    }),
  );
}

beforeAll(async () => {
  const databaseUrl = process.env.E2E_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("E2E_DATABASE_URL must point to a local PostgreSQL instance");
  }
  const target = new URL(databaseUrl);
  if (
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    !["127.0.0.1", "localhost"].includes(target.hostname) ||
    target.search !== ""
  ) {
    throw new Error("Integration tests only allow PostgreSQL on 127.0.0.1 or localhost");
  }
  admin = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  await admin`create database ${admin(databaseName)}`;
  databaseCreated = true;
  target.pathname = `/${databaseName}`;
  sql = postgres(target.toString(), { max: 1, onnotice: () => {} });

  const migrationDirectory = path.resolve(import.meta.dirname, "../../drizzle");
  const journal = JSON.parse(
    await readFile(path.join(migrationDirectory, "meta/_journal.json"), "utf8"),
  ) as { entries: { tag: string }[] };
  for (const migration of journal.entries) {
    const source = await readFile(path.join(migrationDirectory, `${migration.tag}.sql`), "utf8");
    for (const statement of source.split("--> statement-breakpoint")) {
      if (statement.trim()) await sql.unsafe(statement);
    }
  }
  for (const user of [owner, visitor]) {
    await sql`insert into "user" (id, name, email, email_verified)
      values (${user.id}, 'Integration User', ${user.email}, true)`;
  }

  workDir = await mkdtemp(path.join(tmpdir(), "blog-agent-integration-"));
  vi.stubEnv("DATABASE_URL", target.toString());
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("GALLERY_STORAGE_LOCAL_DIR", path.join(workDir, "storage"));
  for (const name of [
    "GALLERY_STORAGE_ENDPOINT",
    "GALLERY_STORAGE_BUCKET",
    "GALLERY_STORAGE_ACCESS_KEY_ID",
    "GALLERY_STORAGE_SECRET_ACCESS_KEY",
    "GALLERY_STORAGE_PUBLIC_URL",
  ]) {
    vi.stubEnv(name, "");
  }
  ({ getDb } = await import("@/db"));
  ({ agentApi } = await import("@/features/blog/agent/agent-api"));
  ({ approveAgent } = await import("@/features/blog/agent/agent-tokens"));
  actions = await import("@/features/blog/agent/connection-actions");
  ({ resolveBlogOwner } = await import("@/features/blog/owner/resolve-blog-owner"));
  posts = await import("@/features/blog/posts/posts");
  comments = await import("@/features/blog/comments/comments");
  proposals = await import("@/features/blog/proposals/proposals");
  publicPosts = await import("@/features/blog/public-posts/public-posts");

  server = createServer(async (incoming, outgoing) => {
    const response = await forwardToApi(incoming);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  });
  origin = await listen(server);
});

afterAll(async () => {
  try {
    server?.close();
    if (getDb) await getDb().$client.end({ timeout: 5 });
    if (sql) await sql.end({ timeout: 5 });
    if (admin && databaseCreated) await admin`drop database ${admin(databaseName)}`;
    if (workDir) await rm(workDir, { recursive: true, force: true });
  } finally {
    if (admin) await admin.end({ timeout: 5 });
    vi.unstubAllEnvs();
  }
});

beforeEach(async () => {
  revalidateTag.mockClear();
  sessionState.current = owner;
  vi.stubEnv("OWNER_EMAILS", owner.email.toUpperCase());
  await sql`update blog_post set published_revision_id = null`;
  await sql`delete from blog_post`;
  await sql`delete from blog_deleted_post`;
  await sql`delete from blog_product`;
  await sql`delete from blog_agent_token`;
  await sql`update "user" set email_verified = true, email = ${owner.email} where id = ${owner.id}`;
});

function call({
  token,
  pathname = "/me",
  method = "GET",
  headers = {},
  body,
}: {
  token?: string;
  pathname?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}) {
  return agentApi.request(`/api/blog/agent${pathname}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body,
  });
}

async function connect({ name = "Claude" }: { name?: string } = {}) {
  const token = randomBytes(32).toString("base64url");
  const result = await actions.approveAgentAction({ tokenHash: hashOf(token), name });
  if (!result.ok) throw new Error(result.error);
  return { token, id: result.value.id };
}

function unwrap<T>(result: BlogResult<T>): T {
  if (!result.ok) throw new Error(`${result.code}: ${result.error}`);
  return result.value;
}

async function signedInOwner() {
  return unwrap(await resolveBlogOwner());
}

async function connectPublisher() {
  const token = randomBytes(32).toString("base64url");
  const { id } = unwrap(
    await approveAgent({
      owner: await signedInOwner(),
      tokenHash: hashOf(token),
      name: "Claude",
      canPublish: true,
    }),
  );
  return { token, id };
}

async function readPost(postId: string) {
  return unwrap(await posts.getPost({ actor: await signedInOwner(), postId }));
}

async function publish(postId: string) {
  const { revision } = await readPost(postId);
  return unwrap(
    await posts.publishPost({ owner: await signedInOwner(), postId, expectedRevision: revision }),
  );
}

async function createVisitorPost({ content }: { content: BlogContent }) {
  vi.stubEnv("OWNER_EMAILS", visitor.email);
  sessionState.current = visitor;
  const actor = await signedInOwner();
  const id = crypto.randomUUID();
  unwrap(await posts.createPost({ actor, id, kind: "article", content }));
  vi.stubEnv("OWNER_EMAILS", owner.email);
  sessionState.current = owner;
  return { id, read: async () => unwrap(await posts.getPost({ actor, postId: id })) };
}

describe("接続の確認", () => {
  it("許可した接続だけが通り、秘密の値は DB に残らない", async () => {
    const pending = randomBytes(32).toString("base64url");
    expect((await call({ token: pending })).status).toBe(401);
    expect(await sql`select 1 from blog_agent_token`).toHaveLength(0);

    const { token, id } = await connect();
    const response = await call({ token });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ connectionId: id });
    const rows = await sql`select * from blog_agent_token`;
    expect(JSON.stringify(rows)).not.toContain(token);
    const days = (rows[0].expires_at.getTime() - rows[0].created_at.getTime()) / 86_400_000;
    expect(days).toBe(90);
  });

  it("形の違う値と、Cookie だけの要求を断る", async () => {
    const { token } = await connect();
    const attempts: Record<string, string>[] = [
      { cookie: `better-auth.session_token=${token}` },
      { authorization: token },
      { authorization: `Basic ${token}` },
      { authorization: `Bearer ${token}x` },
      { authorization: `Bearer ${hashOf(token)}` },
    ];
    for (const headers of attempts) {
      expect((await call({ headers })).status).toBe(401);
    }
  });

  it("期限切れと取り消し済みを断り、取り消した URL では復活しない", async () => {
    const expired = await connect();
    await sql`update blog_agent_token set expires_at = now() - interval '2 days' where id = ${expired.id}`;
    expect((await call({ token: expired.token })).status).toBe(401);

    const revoked = await connect();
    expect(await actions.revokeAgentAction({ tokenId: revoked.id })).toEqual({
      ok: true,
      value: null,
    });
    expect(await actions.revokeAgentAction({ tokenId: revoked.id })).toEqual({
      ok: true,
      value: null,
    });
    expect((await call({ token: revoked.token })).status).toBe(401);
    expect(
      await actions.approveAgentAction({ tokenHash: hashOf(revoked.token), name: "Claude" }),
    ).toMatchObject({ ok: false, code: "conflict" });
    expect((await call({ token: revoked.token })).status).toBe(401);
  });

  it("許可した人が持ち主でなくなったら断る", async () => {
    const { token } = await connect();
    for (const value of ["", " , ", visitor.email]) {
      vi.stubEnv("OWNER_EMAILS", value);
      expect((await call({ token })).status).toBe(403);
    }
    vi.stubEnv("OWNER_EMAILS", owner.email);
    expect((await call({ token })).status).toBe(200);
    await sql`update "user" set email_verified = false where id = ${owner.id}`;
    expect((await call({ token })).status).toBe(403);
    await sql`update "user" set email_verified = true, email = 'moved@blog-integration.invalid' where id = ${owner.id}`;
    expect((await call({ token })).status).toBe(403);
  });

  it("最後に使った日時を 5 分に 1 回だけ書き換える", async () => {
    const { token, id } = await connect();
    const lastUsedAt = async () =>
      (await sql`select last_used_at from blog_agent_token where id = ${id}`)[0].last_used_at;
    expect(await lastUsedAt()).toBeNull();
    await call({ token });
    const first = await lastUsedAt();
    await call({ token });
    expect(await lastUsedAt()).toEqual(first);
    await sql`update blog_agent_token set last_used_at = last_used_at - interval '6 minutes' where id = ${id}`;
    await call({ token });
    expect((await lastUsedAt()).getTime()).toBeGreaterThanOrEqual(first.getTime());
  });
});

describe("許可と取り消し", () => {
  it("持ち主以外は許可も取り消しもできない", async () => {
    const { token, id } = await connect();
    for (const [session, code] of [
      [null, "unauthenticated"],
      [visitor, "forbidden"],
      [{ ...owner, emailVerified: false }, "forbidden"],
    ] as const) {
      sessionState.current = session;
      expect(
        await actions.approveAgentAction({ tokenHash: "a".repeat(64), name: "x" }),
      ).toMatchObject({ ok: false, code });
      expect(await actions.revokeAgentAction({ tokenId: id })).toMatchObject({ ok: false, code });
    }
    expect(await sql`select 1 from blog_agent_token`).toHaveLength(1);
    expect((await call({ token })).status).toBe(200);
  });

  it("二度押しても 1 件にまとまり、別の利用者の接続は取り消せない", async () => {
    const input = { tokenHash: "b".repeat(64), name: "Codex" };
    const results = await Promise.all([
      actions.approveAgentAction(input),
      actions.approveAgentAction(input),
    ]);
    expect(results.map(({ ok }) => ok)).toEqual([true, true]);
    const [row] = await sql`select id from blog_agent_token`;
    vi.stubEnv("OWNER_EMAILS", visitor.email);
    sessionState.current = visitor;
    expect(await actions.revokeAgentAction({ tokenId: row.id })).toMatchObject({
      ok: false,
      code: "not-found",
    });
  });

  it.each([
    { tokenHash: "A".repeat(64), name: "x" },
    { tokenHash: "a".repeat(63), name: "x" },
    { tokenHash: "a".repeat(64), name: " " },
    { tokenHash: "a".repeat(64), name: "x\u202Ey" },
  ])("正しくない接続の URL を断る: %j", async (input) => {
    expect(await actions.approveAgentAction(input)).toMatchObject({ ok: false, code: "invalid" });
  });
});

describe("API", () => {
  const id = "3f0f2f5c-55b1-4a0c-9d58-6a9f7a1f0c11";
  const content = { title: "題名", excerpt: "", body: "本文", tags: [] };

  it.each([
    ["POST", `/posts/${id}/publish`],
    ["POST", `/posts/${id}/withdraw`],
    ["DELETE", `/posts/${id}`],
    ["PATCH", `/posts/${id}`],
    ["PUT", `/posts/${id}/slug`],
    ["GET", `/posts/${id}/revisions`],
    ["GET", "/connections"],
    ["DELETE", "/connections"],
  ])("公開を許可していない接続には、公開・削除・接続の管理が無い: %s %s", async (method, pathname) => {
    const { token } = await connect();
    const actor = await signedInOwner();
    unwrap(await posts.createPost({ actor, id, kind: "article", content }));
    const before = await readPost(id);
    const response = await call({ token, method, pathname });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: "この操作はありません。" });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await readPost(id)).toEqual(before);
  });

  it("別の利用者の原稿は、読むことも書くこともできない", async () => {
    const { token } = await connect();
    const other = await createVisitorPost({ content: { ...content, body: "別の人の下書き" } });
    const before = await other.read();
    const proposal = { baseRevision: 1, content, note: "直した", commentIds: [] };
    const attempts = [
      ["GET", ""],
      ["GET", "/comments"],
      ["GET", "/check"],
      ["PUT", "/draft", { expectedRevision: 1, content }],
      ["POST", "/proposals", proposal],
    ] as const;
    for (const [method, suffix, body] of attempts) {
      const response = await call({
        token,
        method,
        pathname: `/posts/${other.id}${suffix}`,
        body: body && JSON.stringify(body),
      });
      expect(response.status, `${method} ${suffix}`).toBe(404);
      expect(await response.text()).not.toContain("別の人の下書き");
    }
    const taken = await call({
      token,
      method: "POST",
      pathname: "/posts",
      body: JSON.stringify({ id: other.id, kind: "article", content }),
    });
    expect(taken.status).toBe(409);
    expect(await taken.json()).not.toHaveProperty("currentRevision");
    expect(await (await call({ token, pathname: "/posts" })).json()).toEqual({ posts: [] });
    expect(await other.read()).toEqual(before);
  });

  it("成功も失敗も保存させず、失敗の種類を status で伝える", async () => {
    const { token } = await connect();
    const post = (body: unknown) =>
      call({ token, method: "POST", pathname: "/posts", body: JSON.stringify(body) });
    const put = (expectedRevision: number) =>
      call({
        token,
        method: "PUT",
        pathname: `/posts/${id}/draft`,
        body: JSON.stringify({ expectedRevision, content }),
      });
    const responses = {
      denied: await call({}),
      created: await post({ id, kind: "article", content }),
      conflict: await put(9),
      invalid: await post({ id: "../x", kind: "article", content }),
      broken: await call({ token, method: "POST", pathname: "/posts", body: "{" }),
      tooLarge: await post({
        id,
        kind: "article",
        content: { ...content, body: "a".repeat(1024 * 1024) },
      }),
      missing: await call({ token, pathname: `/posts/${crypto.randomUUID()}` }),
      malformedId: await call({ token, pathname: "/posts/x" }),
    };
    expect(
      Object.fromEntries(Object.entries(responses).map(([key, { status }]) => [key, status])),
    ).toEqual({
      denied: 401,
      created: 200,
      conflict: 409,
      invalid: 400,
      broken: 400,
      tooLarge: 413,
      missing: 404,
      malformedId: 404,
    });
    for (const response of Object.values(responses)) {
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
    expect(await responses.conflict.json()).toMatchObject({ code: "conflict", currentRevision: 1 });
  });

  it("想定外の失敗で、原稿や SQL を応答とログに出さない", async () => {
    const { token } = await connect();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    // 版の保存だけを失敗させ、原稿を引数に持つ本物の Drizzle の例外を起こす
    await sql`alter table blog_revision rename to blog_revision_unavailable`;
    let response: Response;
    try {
      response = await call({
        token,
        method: "POST",
        pathname: "/posts",
        body: JSON.stringify({ id, kind: "article", content: { ...content, body: "秘密の原稿" } }),
      });
    } finally {
      await sql`alter table blog_revision_unavailable rename to blog_revision`;
    }
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const text = await response.text();
    expect(log).toHaveBeenCalledOnce();
    for (const output of [text, inspect(log.mock.calls, { depth: null })]) {
      expect(output).not.toContain("秘密");
      expect(output).not.toContain("blog_revision");
    }
    expect(await sql`select 1 from blog_post`).toHaveLength(0);
    log.mockRestore();
  });
});

describe("公開を許可した接続", () => {
  const id = "3f0f2f5c-55b1-4a0c-9d58-6a9f7a1f0c11";
  const content = { title: "題名", excerpt: "", body: "本文", tags: [] };
  const operations = [
    { name: "公開", method: "POST", suffix: "/publish", input: {} },
    { name: "取り下げ", method: "POST", suffix: "/withdraw", input: {} },
    { name: "削除", method: "DELETE", suffix: "", input: { confirmDelete: true } },
  ];

  async function createOwnPost(overrides: Partial<BlogContent> = {}) {
    const actor = await signedInOwner();
    unwrap(
      await posts.createPost({
        actor,
        id,
        kind: "article",
        content: { ...content, ...overrides },
      }),
    );
    return readPost(id);
  }

  function send({
    token,
    method,
    suffix,
    body,
    postId = id,
  }: {
    token: string;
    method: string;
    suffix: string;
    body: unknown;
    postId?: string;
  }) {
    return call({
      token,
      method,
      pathname: `/posts/${postId}${suffix}`,
      body: JSON.stringify(body),
    });
  }

  it("公開、取り下げ、削除の順に進み、そのたびに公開ページの cache を消す", async () => {
    const { token } = await connectPublisher();
    const { slug, revision } = await createOwnPost();
    const body = { expectedRevision: revision };

    const published = await send({ token, method: "POST", suffix: "/publish", body });
    expect(published.status).toBe(200);
    expect(published.headers.get("cache-control")).toBe("private, no-store");
    expect(await published.json()).toEqual({ saved: { postId: id, slug, revision } });
    expect(await publicPosts.getPublicPost({ slug })).toMatchObject({ title: "題名" });
    expect(revalidateTag.mock.calls).toEqual([["blog-public", { expire: 0 }]]);

    const withdrawn = await send({ token, method: "POST", suffix: "/withdraw", body });
    expect(withdrawn.status).toBe(200);
    expect(await withdrawn.json()).toEqual({ saved: { postId: id, slug, revision } });
    expect(await publicPosts.getPublicPost({ slug })).toBeNull();
    expect(revalidateTag).toHaveBeenCalledTimes(2);

    const deleted = await send({
      token,
      method: "DELETE",
      suffix: "",
      body: { ...body, confirmDelete: true },
    });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ deleted: { postId: id } });
    expect(await sql`select 1 from blog_post where id = ${id}`).toHaveLength(0);
    expect(revalidateTag).toHaveBeenCalledTimes(3);
  });

  it("公開中の原稿は、取り下げるまで削除できない", async () => {
    const { token } = await connectPublisher();
    const { slug, revision } = await createOwnPost();
    await publish(id);
    const response = await send({
      token,
      method: "DELETE",
      suffix: "",
      body: { expectedRevision: revision, confirmDelete: true },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid" });
    expect(await publicPosts.getPublicPost({ slug })).toMatchObject({ title: "題名" });
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("公開前の点検に通らない原稿は公開しない", async () => {
    const { token } = await connectPublisher();
    const { revision } = await createOwnPost({ title: "" });
    const response = await send({
      token,
      method: "POST",
      suffix: "/publish",
      body: { expectedRevision: revision },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid" });
    expect(await readPost(id)).toMatchObject({ isPublished: false, publishedAt: null });
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it.each(operations)("$name は、読んだ後に編集された原稿を変えない", async (operation) => {
    const { token } = await connectPublisher();
    const { revision } = await createOwnPost();
    if (operation.name === "取り下げ") await publish(id);
    const edited = unwrap(
      await posts.saveDraft({
        actor: await signedInOwner(),
        postId: id,
        expectedRevision: revision,
        content: { ...content, body: "持ち主が直した本文" },
      }),
    );
    const before = await readPost(id);
    const response = await send({
      token,
      ...operation,
      body: { ...operation.input, expectedRevision: revision },
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "conflict",
      currentRevision: edited.revision,
    });
    expect(await readPost(id)).toEqual(before);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it.each(operations)("$name は、版の番号が無い要求を断る", async (operation) => {
    const { token } = await connectPublisher();
    await createOwnPost();
    const before = await readPost(id);
    const response = await send({ token, ...operation, body: operation.input });
    expect(response.status).toBe(400);
    expect(await readPost(id)).toEqual(before);
  });

  it.each([{}, { confirmDelete: false }, { confirmDelete: "true" }])(
    "削除は、確認の無い要求を断る: %j",
    async (input) => {
      const { token } = await connectPublisher();
      const { revision } = await createOwnPost();
      const response = await send({
        token,
        method: "DELETE",
        suffix: "",
        body: { ...input, expectedRevision: revision },
      });
      expect(response.status).toBe(400);
      expect(await readPost(id)).toMatchObject({ id, revision });
    },
  );

  it.each(operations)("$name は、別の利用者の原稿と無い原稿に届かない", async (operation) => {
    const { token } = await connectPublisher();
    const other = await createVisitorPost({ content });
    const before = await other.read();
    for (const postId of [other.id, crypto.randomUUID(), "x"]) {
      const response = await send({
        token,
        ...operation,
        postId,
        body: { ...operation.input, expectedRevision: 1 },
      });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({
        code: "not-found",
        error: expect.stringContaining("見つかりません"),
      });
    }
    expect(await other.read()).toEqual(before);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it.each(operations)("$name は、許可の無い接続が許可を名乗っても使えない", async (operation) => {
    const { token } = await connect();
    const { revision } = await createOwnPost();
    const before = await readPost(id);
    const response = await call({
      token,
      method: operation.method,
      pathname: `/posts/${id}${operation.suffix}?canPublish=true`,
      headers: { "x-can-publish": "true" },
      body: JSON.stringify({ ...operation.input, expectedRevision: revision, canPublish: true }),
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: "この操作はありません。" });
    expect(await readPost(id)).toEqual(before);
  });

  it.each(operations)("$name は、取り消した接続では使えない", async (operation) => {
    const { token, id: tokenId } = await connectPublisher();
    const { revision } = await createOwnPost();
    const before = await readPost(id);
    unwrap(await actions.revokeAgentAction({ tokenId }));
    const response = await send({
      token,
      ...operation,
      body: { ...operation.input, expectedRevision: revision },
    });
    expect(response.status).toBe(401);
    expect(await readPost(id)).toEqual(before);
  });
});

function runCli({
  args,
  home,
  env = {},
  onOutput,
}: {
  args: string[];
  home: string;
  env?: Record<string, string>;
  onOutput?: (output: string) => void;
}) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      cwd: home,
      env: { NODE_ENV: "test", PATH: process.env.PATH, HOME: home, ...env },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      onOutput?.(stdout);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", reject);
    child.once("close", (code) => resolve({ code, stdout, stderr }));
  });
}

describe("CLI", () => {
  it("login から下書き、改稿案、logout まで通り、秘密の値を出さない", async () => {
    const home = await mkdtemp(path.join(workDir, "home-"));
    const outputs: string[] = [];
    const run = async (...args: string[]) => {
      const result = await runCli({ args, home });
      outputs.push(result.stdout, result.stderr);
      return result;
    };

    let approval: Promise<unknown> | undefined;
    const login = await runCli({
      args: ["login", "--name", "Claude", "--origin", origin],
      home,
      onOutput: (output) => {
        const url = /http:\S+/.exec(output)?.[0];
        if (!url || approval) return;
        const query = new URL(url).searchParams;
        const tokenHash = query.get("connect") ?? "";
        expect(output).toContain(`${tokenHash.slice(0, 4)}-${tokenHash.slice(4, 8)}`);
        approval = actions.approveAgentAction({ tokenHash, name: query.get("name") });
      },
    });
    outputs.push(login.stdout, login.stderr);
    expect(await approval).toMatchObject({ ok: true, value: { name: "Claude" } });
    expect(login).toMatchObject({ code: 0, stderr: "" });
    expect(login.stdout).toContain("接続しました");

    const directory = path.join(home, ".config/utopi-blog");
    const credentials = path.join(directory, "credentials.json");
    expect((await stat(directory)).mode & 0o777).toBe(0o700);
    expect((await stat(credentials)).mode & 0o777).toBe(0o600);
    expect(await readdir(directory)).toEqual(["credentials.json"]);
    const { token } = JSON.parse(await readFile(credentials, "utf8"));

    const file = path.join(home, "draft.md");
    const body = '---\n# 見出し\n\n  字下げ: "引用"\n';
    await writeFile(file, `---\ntitle: "充電: \\"記録\\""\ntags: ["充電","電池"]\n---\n${body}`);
    expect((await run("create", file)).code).toBe(0);
    const [{ id: postId }] = await sql`select id from blog_post`;
    expect(await readPost(postId)).toMatchObject({
      revision: 1,
      isPublished: false,
      kind: "article",
      title: '充電: "記録"',
      tags: ["充電", "電池"],
      body,
    });
    expect(await readFile(file, "utf8")).toContain(`id: "${postId}"\nrevision: 1\n`);
    expect((await run("create", file)).code).toBe(1);
    expect(await sql`select 1 from blog_post`).toHaveLength(1);

    const copy = path.join(home, "copy.md");
    expect((await run("read", postId, "--out", copy)).code).toBe(0);
    expect(await readFile(copy, "utf8")).toBe(await readFile(file, "utf8"));
    expect((await run("read", postId, "--out", copy)).code).toBe(1);

    await writeFile(file, (await readFile(file, "utf8")).replace("見出し", "新しい見出し"));
    expect((await run("draft", postId, file)).code).toBe(0);
    const revisedBody = body.replace("見出し", "新しい見出し");
    expect(await readPost(postId)).toMatchObject({ revision: 2, body: revisedBody });
    expect((await run("draft", postId, file)).code).toBe(0);
    expect((await readPost(postId)).revision).toBe(2);

    const conflict = await run("draft", postId, copy);
    expect(conflict.code).toBe(1);
    expect(conflict.stderr).toContain(`pnpm blog read ${postId}`);
    const stale = await run("revise", postId, copy, "--note", "直した", "--json");
    expect(stale.code).toBe(1);
    expect(JSON.parse(stale.stderr)).toMatchObject({ code: "stale", currentRevision: 2 });
    expect(await readPost(postId)).toMatchObject({ body: revisedBody, proposals: [] });

    const signedIn = await signedInOwner();
    const comment = unwrap(
      await comments.addComment({
        owner: signedIn,
        postId,
        expectedRevision: 2,
        blockIndex: 2,
        body: "短くする",
      }),
    );
    const listed = (await run("comments", postId)).stdout;
    expect(listed).toContain(comment.id);
    expect(listed).toContain('字下げ: "引用"');
    expect(listed).toContain("短くする");

    const proposedBody = revisedBody.replace('字下げ: "引用"', "引用");
    await writeFile(file, (await readFile(file, "utf8")).replace('字下げ: "引用"', "引用"));
    expect(
      (await run("revise", postId, file, "--note", "短くした", "--comments", comment.id)).code,
    ).toBe(0);
    const proposed = await readPost(postId);
    expect(proposed).toMatchObject({
      revision: 2,
      body: revisedBody,
      proposals: [
        {
          baseRevision: 2,
          body: proposedBody,
          note: "短くした",
          commentIds: [comment.id],
          agentName: "Claude",
        },
      ],
    });
    const summary = (await run("list")).stdout;
    expect(summary).toContain("メモ 1 件");
    expect(summary).toContain("改稿案 1 件");

    unwrap(
      await proposals.acceptProposal({
        owner: signedIn,
        proposalId: proposed.proposals[0].id,
        expectedRevision: 2,
        replaceNewerDraft: false,
      }),
    );
    expect(await readPost(postId)).toMatchObject({ revision: 3, body: proposedBody });
    expect((await run("comments", postId)).stdout).toBe("未解決の修正メモはありません。\n");

    expect((await run("list")).stdout).toContain(postId);
    const checked = await run("check", postId);
    expect(checked.code).toBe(0);
    expect(checked.stdout).toMatch(/^確認 {2}2 行目: /);
    await writePng(path.join(home, "photo.png"));
    expect((await run("asset", "photo.png")).stdout).toMatch(
      /^!\[\]\(\/blog\/media\/[0-9a-f-]{36}\)/,
    );
    await writeFile(path.join(home, "broken.png"), "png");
    expect((await run("asset", "broken.png")).code).toBe(1);
    await sql`insert into blog_product (id, user_id, name, links)
      values ('cell', ${owner.id}, '電池', '[]'), ('other', ${visitor.id}, '別の人の商品', '[]')`;
    expect((await run("products")).stdout).toBe("::product[cell]  電池\n");
    expect((await run("preview", postId)).stdout).toBe(`${origin}/lab/blog/manage/${postId}\n`);

    expect((await run("logout")).code).toBe(0);
    expect(await readdir(directory)).toEqual([]);
    expect((await run("list")).code).toBe(1);

    expect(outputs.join("\n")).not.toContain(token);
  });

  it("保存の後に応答が届かず作り直しても、同じ id で送り 1 件にまとまる", async () => {
    const home = await mkdtemp(path.join(workDir, "home-"));
    const { token } = await connect();
    let requestCount = 0;
    const unstable = createServer(async (incoming, outgoing) => {
      requestCount += 1;
      const response = await forwardToApi(incoming);
      if (requestCount === 1) {
        incoming.socket.destroy();
        return;
      }
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    });
    await saveToken({ home, origin: await listen(unstable), token });
    const file = path.join(home, "short.md");
    await writeFile(file, "短文\n");
    expect((await runCli({ args: ["create", file, "--short"], home })).code).toBe(1);
    expect(await sql`select 1 from blog_post`).toHaveLength(1);
    expect((await runCli({ args: ["create", file], home })).code).toBe(0);
    unstable.close();
    expect(requestCount).toBe(2);
    const rows = await sql`select id, kind, body, revision from blog_post`;
    expect(rows).toEqual([{ id: expect.any(String), kind: "short", body: "短文\n", revision: 1 }]);
    expect(await readFile(file, "utf8")).toContain(
      `id: "${rows[0].id}"\nrevision: 1\nkind: "short"`,
    );
  });

  it("持ち主が編集した下書きには、手元の原稿に新しい版の番号を付けず、上書きもしない", async () => {
    const { run, file, postId } = await createDraftWithCli({ source: "本文" });
    unwrap(
      await posts.saveDraft({
        actor: await signedInOwner(),
        postId,
        expectedRevision: 1,
        content: { title: "", excerpt: "", body: "持ち主の編集", tags: [] },
      }),
    );
    const unsaved = (await readFile(file, "utf8")).replace("revision: 1\n", "");
    await writeFile(file, unsaved);
    const resent = await run("create", file);
    expect(resent.code).toBe(1);
    expect(resent.stderr).toContain(`pnpm blog read ${postId}`);
    expect(await readFile(file, "utf8")).toBe(unsaved);

    const latest = path.join(path.dirname(file), "latest.md");
    expect((await run("read", postId, "--out", latest)).code).toBe(0);
    await writeFile(latest, (await readFile(latest, "utf8")).replace("持ち主の編集", "上書き"));
    const refused = await run("draft", postId, latest, "--json");
    expect(refused.code).toBe(1);
    expect(JSON.parse(refused.stderr)).toMatchObject({ code: "forbidden" });
    expect(await readPost(postId)).toMatchObject({ revision: 2, body: "持ち主の編集" });
  });

  it("公開した後は、下書きを直接上書きできず、改稿案を出しても公開中の内容は変わらない", async () => {
    const { run, file, postId, connectionId } = await createDraftWithCli({
      source: '---\ntitle: "題名"\n---\n公開した本文\n',
    });
    const { slug } = await publish(postId);
    const published = await publicPosts.getPublicPost({ slug });
    expect(published).toMatchObject({ title: "題名", body: "公開した本文\n" });
    const before = await readPost(postId);

    await writeFile(file, (await readFile(file, "utf8")).replace("公開した本文", "直した本文"));
    const refused = await run("draft", postId, file, "--json");
    expect(refused.code).toBe(1);
    expect(JSON.parse(refused.stderr)).toMatchObject({ code: "forbidden", currentRevision: 1 });
    expect(await readPost(postId)).toEqual(before);
    expect(await publicPosts.getPublicPost({ slug })).toEqual(published);

    expect((await run("revise", postId, file, "--note", "直した")).code).toBe(0);
    const proposed = await readPost(postId);
    expect(proposed).toEqual({
      ...before,
      proposals: [expect.objectContaining({ body: "直した本文\n", baseRevision: 1 })],
    });
    expect(await publicPosts.getPublicPost({ slug })).toEqual(published);

    unwrap(
      await proposals.acceptProposal({
        owner: await signedInOwner(),
        proposalId: proposed.proposals[0].id,
        expectedRevision: 1,
        replaceNewerDraft: false,
      }),
    );
    expect((await run("list")).stdout).toContain("公開中・未公開の変更あり");
    expect(await publicPosts.getPublicPost({ slug })).toEqual(published);
    await publish(postId);
    expect(await publicPosts.getPublicPost({ slug })).toMatchObject({ body: "直した本文\n" });

    unwrap(await actions.revokeAgentAction({ tokenId: connectionId }));
    const revoked = await run("revise", postId, file, "--note", "取り消し後", "--json");
    expect(revoked.code).toBe(1);
    expect(JSON.parse(revoked.stderr)).toMatchObject({ code: "unauthenticated" });
    expect((await readPost(postId)).proposals).toEqual([]);
  });

  it("check は、持ち主の画像と商品だけを登録済みと認め、公開できるかと一致する", async () => {
    const { run, file, postId, home } = await createDraftWithCli({ source: "本文" });
    await sql`insert into blog_product (id, user_id, name, links)
      values ('cell', ${owner.id}, '電池', '[]'), ('other', ${visitor.id}, '別の人の商品', '[]')`;
    const otherAssetId = crypto.randomUUID();
    await sql`insert into blog_asset
      (id, user_id, content_hash, file_name, width, height, variants, encryption_key)
      values (${otherAssetId}, ${visitor.id}, 'hash', 'x.png', 40, 20, '[]', 'key')`;
    await writePng(path.join(home, "photo.png"));
    const image = (await run("asset", "photo.png")).stdout.split("  ")[0].replace("![]", "![電池]");
    const publishResult = async () => {
      const { revision } = await readPost(postId);
      return posts.publishPost({
        owner: await signedInOwner(),
        postId,
        expectedRevision: revision,
      });
    };
    const checkBody = async ({ title, body }: { title: string; body: string }) => {
      const meta = `id: "${postId}"\nrevision: ${(await readPost(postId)).revision}`;
      await writeFile(file, `---\n${meta}\ntitle: "${title}"\n---\n${body}`);
      expect((await run("draft", postId, file)).code).toBe(0);
      return run("check", postId);
    };

    for (const [title, body, message] of [
      ["", "本文", "題名がありません"],
      ["題名", "::product[missing]", "1 行目: 商品「missing」は登録されていません"],
      ["題名", "::product[other]", "1 行目: 商品「other」は登録されていません"],
      ["題名", `![図](/blog/media/${otherAssetId})`, `画像「${otherAssetId}」は登録されていません`],
    ]) {
      const checked = await checkBody({ title, body });
      expect(checked, body).toMatchObject({ code: 1, stderr: "" });
      expect(checked.stdout).toContain(message);
      expect(await publishResult()).toMatchObject({ ok: false, code: "invalid" });
    }

    expect(await checkBody({ title: "題名", body: `${image}\n\n::product[cell]` })).toEqual({
      code: 0,
      stdout: "問題は見つかりませんでした。\n",
      stderr: "",
    });
    expect(await publishResult()).toMatchObject({ ok: true });
  });

  it("転送先や、接続先と違う origin に秘密の値を送らない", async () => {
    const home = await mkdtemp(path.join(workDir, "home-"));
    const received = vi.fn();
    const other = createServer((_, outgoing) => {
      received();
      outgoing.end("{}");
    });
    const otherOrigin = await listen(other);
    const redirecting = createServer((_, outgoing) => {
      outgoing.writeHead(307, { location: `${otherOrigin}/api/blog/agent/posts` });
      outgoing.end();
    });
    await saveToken({ home, origin: await listen(redirecting) });
    expect((await runCli({ args: ["list"], home })).stderr).toContain("転送");
    const mismatch = await runCli({
      args: ["list"],
      home,
      env: { UTOPI_BLOG_ORIGIN: otherOrigin },
    });
    expect(mismatch.code).toBe(1);
    const insecure = await runCli({
      args: ["login", "--name", "x", "--origin", "http://blog.example"],
      home,
    });
    expect(insecure.stderr).toContain("https");
    other.close();
    redirecting.close();
    expect(received).not.toHaveBeenCalled();
  });
});

async function writePng(file: string) {
  await sharp({ create: { width: 40, height: 20, channels: 3, background: "red" } })
    .png()
    .toFile(file);
}

async function createDraftWithCli({ source }: { source: string }) {
  const home = await mkdtemp(path.join(workDir, "home-"));
  const { token, id: connectionId } = await connect();
  await saveToken({ home, origin, token });
  const run = (...args: string[]) => runCli({ args, home });
  const file = path.join(home, "draft.md");
  await writeFile(file, source);
  const created = await run("create", file, "--json");
  expect(created).toMatchObject({ code: 0, stderr: "" });
  const postId: string = JSON.parse(created.stdout).saved.postId;
  return { home, run, file, postId, connectionId };
}

async function saveToken({
  home,
  origin: tokenOrigin,
  token = randomBytes(32).toString("base64url"),
}: {
  home: string;
  origin: string;
  token?: string;
}) {
  const directory = path.join(home, ".config/utopi-blog");
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, "credentials.json"),
    JSON.stringify({ origin: tokenOrigin, token }),
  );
}
