import { readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AgentActor,
  BlogContent,
  BlogResult,
  OwnerActor,
  PublisherActor,
} from "@/features/blog/model";

// 認証のセッションと Next.js の実行環境だけを差し替え、DB と原稿の処理は本物を使う
const sessionState = vi.hoisted(() => ({
  current: null as null | { id: string; email: string; emailVerified: boolean },
}));

vi.mock("@/features/auth/get-session/get-session", () => ({
  getSession: async () => (sessionState.current ? { user: sessionState.current } : null),
}));

const cacheCalls = vi.hoisted(() => ({ updateTag: [] as string[] }));

vi.mock("next/cache", () => ({
  unstable_cache: <T>(fn: T) => fn,
  updateTag: (tag: string) => {
    cacheCalls.updateTag.push(tag);
  },
}));

const databaseName = `blog_store_integration_${crypto.randomUUID().replaceAll("-", "")}`;
let admin: ReturnType<typeof postgres> | undefined;
let sql: ReturnType<typeof postgres>;
let databaseCreated = false;
let getDb: typeof import("@/db").getDb | undefined;
let actions: typeof import("@/features/blog/actions");
let posts: typeof import("@/features/blog/posts/posts");
let comments: typeof import("@/features/blog/comments/comments");
let proposals: typeof import("@/features/blog/proposals/proposals");
let publicPosts: typeof import("@/features/blog/public-posts/public-posts");

const ownerUser = { id: "blog-owner", email: "owner@blog-integration.invalid" };
const visitorUser = { id: "blog-visitor", email: "visitor@blog-integration.invalid" };
const owner = { type: "owner", userId: ownerUser.id } as OwnerActor;
const visitor = { type: "owner", userId: visitorUser.id } as OwnerActor;
const agent = { type: "agent", userId: ownerUser.id, tokenId: "agent-token" } as AgentActor;
const visitorAgent = { ...agent, userId: visitorUser.id } as AgentActor;
const publisherAgent = { ...agent, canPublish: true } as PublisherActor;
const visitorPublisherAgent = { ...visitorAgent, canPublish: true } as PublisherActor;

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
  for (const user of [ownerUser, visitorUser]) {
    await sql`insert into "user" (id, name, email, email_verified)
      values (${user.id}, 'Integration User', ${user.email}, true)`;
  }
  await sql`insert into blog_agent_token (id, user_id, name, token_hash, expires_at)
    values (${agent.tokenId}, ${ownerUser.id}, '手元の CLI', 'hash', now() + interval '1 day')`;

  vi.stubEnv("DATABASE_URL", target.toString());
  ({ getDb } = await import("@/db"));
  actions = await import("@/features/blog/actions");
  posts = await import("@/features/blog/posts/posts");
  comments = await import("@/features/blog/comments/comments");
  proposals = await import("@/features/blog/proposals/proposals");
  publicPosts = await import("@/features/blog/public-posts/public-posts");
});

afterAll(async () => {
  try {
    if (getDb) await getDb().$client.end({ timeout: 5 });
    if (sql) await sql.end({ timeout: 5 });
    if (admin && databaseCreated) await admin`drop database ${admin(databaseName)}`;
  } finally {
    if (admin) await admin.end({ timeout: 5 });
    vi.unstubAllEnvs();
  }
});

beforeEach(async () => {
  vi.stubEnv("OWNER_EMAILS", ownerUser.email);
  sessionState.current = { ...ownerUser, emailVerified: true };
  cacheCalls.updateTag.length = 0;
  await sql`update blog_post set published_revision_id = null`;
  await sql`delete from blog_post`;
});

afterEach(() => {
  vi.restoreAllMocks();
});

function contentOf(overrides: Partial<BlogContent> = {}): BlogContent {
  return {
    title: "充電器を選ぶ",
    excerpt: "旅行に持っていく充電器の話",
    body: "最初の段落\n\n次の段落",
    tags: ["充電"],
    ...overrides,
  };
}

function unwrap<T>(result: BlogResult<T>): T {
  if (!result.ok) throw new Error(`${result.code}: ${result.error}`);
  return result.value;
}

async function createArticle(content: Partial<BlogContent> = {}) {
  const id = crypto.randomUUID();
  return unwrap(
    await posts.createPost({ actor: owner, id, kind: "article", content: contentOf(content) }),
  );
}

async function createAgentArticle() {
  const id = crypto.randomUUID();
  return unwrap(
    await posts.createPost({ actor: agent, id, kind: "article", content: contentOf() }),
  );
}

async function propose({
  postId,
  baseRevision,
  body,
  commentIds = [],
}: {
  postId: string;
  baseRevision: number;
  body: string;
  commentIds?: string[];
}) {
  const { proposalId } = unwrap(
    await proposals.createProposal({
      agent,
      postId,
      baseRevision,
      content: contentOf({ body }),
      note: "読みやすくしました",
      commentIds,
    }),
  );
  return proposalId;
}

async function revisionNumbers(postId: string) {
  return unwrap(await posts.listRevisions({ owner, postId })).map(({ number }) => number);
}

async function backdateRevisions(postId: string) {
  await sql`update blog_revision set created_at = created_at - interval '11 minutes'
    where post_id = ${postId}`;
}

describe("下書きの保存", () => {
  it("同時に保存すると片方だけが成功し、もう片方は今の版を受け取る", async () => {
    const { postId } = await createArticle();
    const results = await Promise.all(
      ["A", "B"].map((body) =>
        posts.saveDraft({
          actor: owner,
          postId,
          expectedRevision: 1,
          content: contentOf({ body }),
        }),
      ),
    );
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(results.find(({ ok }) => !ok)).toMatchObject({ code: "conflict", currentRevision: 2 });
    expect(await revisionNumbers(postId)).toEqual([2, 1]);
  });

  it("中身が変わらない保存では版が増えない", async () => {
    const { postId } = await createArticle();
    const saved = await posts.saveDraft({
      actor: owner,
      postId,
      expectedRevision: 1,
      content: contentOf(),
    });
    expect(saved).toMatchObject({ ok: true, value: { revision: 1 } });
    expect(await revisionNumbers(postId)).toEqual([1]);
  });

  it.each([
    { title: "別の題名" },
    { excerpt: "別の概要" },
    { body: "別の本文" },
    { tags: ["充電", "旅行"] },
    { tags: [] },
  ])("%j だけの変更も保存する", async (change) => {
    const { postId } = await createArticle();
    const content = contentOf(change);
    unwrap(await posts.saveDraft({ actor: owner, postId, expectedRevision: 1, content }));
    expect(unwrap(await posts.getPost({ actor: owner, postId }))).toMatchObject({
      ...content,
      revision: 2,
    });
  });

  it("続けた自動保存は 1 つの版にまとめ、10 分を過ぎた版は残す", async () => {
    const { postId } = await createArticle();
    for (const revision of [1, 2, 3]) {
      unwrap(
        await posts.saveDraft({
          actor: owner,
          postId,
          expectedRevision: revision,
          content: contentOf({ body: `本文 ${revision + 1}` }),
        }),
      );
    }
    expect(await revisionNumbers(postId)).toEqual([4, 1]);

    await backdateRevisions(postId);
    unwrap(
      await posts.saveDraft({
        actor: owner,
        postId,
        expectedRevision: 4,
        content: contentOf({ body: "本文 5" }),
      }),
    );
    expect(await revisionNumbers(postId)).toEqual([5, 4, 1]);
  });

  it("公開中の版、メモの版、改稿案の元の版は、続けて保存しても残す", async () => {
    const { postId } = await createArticle();
    const save = (revision: number) =>
      posts
        .saveDraft({
          actor: owner,
          postId,
          expectedRevision: revision,
          content: contentOf({ body: `本文 ${revision + 1}` }),
        })
        .then(unwrap);
    await save(1);
    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 2 }));
    await save(2);
    unwrap(
      await comments.addComment({
        owner,
        postId,
        expectedRevision: 3,
        blockIndex: null,
        body: "短く",
      }),
    );
    await save(3);
    await propose({ postId, baseRevision: 4, body: "案" });
    await save(4);
    await save(5);
    expect(await revisionNumbers(postId)).toEqual([6, 4, 3, 2, 1]);
  });

  it("本文が参照する画像と商品を写しに残す", async () => {
    const assetId = crypto.randomUUID();
    const { postId } = await createArticle({
      body: `![充電器](/blog/media/${assetId})\n\n::product[charger-65w]`,
    });
    const [revision] = await sql`select asset_ids, product_ids from blog_revision
      where post_id = ${postId}`;
    expect(revision).toEqual({ asset_ids: [assetId], product_ids: ["charger-65w"] });
  });
});

describe("原稿の作成", () => {
  it("同じ作成を同時に送っても 1 件にまとまり、編集したあとの再送でも編集を失わない", async () => {
    const input = {
      actor: owner,
      id: crypto.randomUUID(),
      kind: "article" as const,
      content: contentOf(),
    };
    const [first, second] = await Promise.all([posts.createPost(input), posts.createPost(input)]);
    expect(first).toMatchObject({ ok: true, value: { revision: 1 } });
    expect(second).toEqual(first);
    unwrap(
      await posts.saveDraft({
        actor: owner,
        postId: input.id,
        expectedRevision: 1,
        content: contentOf({ body: "編集後" }),
      }),
    );
    expect(await posts.createPost(input)).toMatchObject({ ok: true, value: { revision: 2 } });
    expect(await posts.listPosts({ actor: owner })).toHaveLength(1);
    expect(unwrap(await posts.getPost({ actor: owner, postId: input.id })).body).toBe("編集後");
  });

  it("同じ id で中身の違う作成と、別の持ち主の id は conflict にする", async () => {
    const { postId: id } = await createArticle();
    const different = await posts.createPost({
      actor: owner,
      id,
      kind: "article",
      content: contentOf({ body: "書き直した本文" }),
    });
    expect(different).toMatchObject({ ok: false, code: "conflict", currentRevision: 1 });

    const other = await posts.createPost({
      actor: visitor,
      id,
      kind: "article",
      content: contentOf(),
    });
    expect(other).toMatchObject({ ok: false, code: "conflict" });
    expect(other).not.toHaveProperty("currentRevision");
  });

  it("URL は日本時間の日付で始まり、重複したら作り直す", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T15:30:00Z") });
    try {
      const random = vi.spyOn(crypto, "getRandomValues");
      const fill = (value: number) => (array: unknown) => (array as Uint8Array).fill(value);
      random.mockImplementationOnce(fill(0) as typeof crypto.getRandomValues);
      expect((await createArticle()).slug).toBe("20261231-aaaaaa");
      random.mockImplementationOnce(fill(0) as typeof crypto.getRandomValues);
      random.mockImplementationOnce(fill(1) as typeof crypto.getRandomValues);
      expect((await createArticle()).slug).toBe("20261231-bbbbbb");
    } finally {
      vi.useRealTimers();
    }
  });

  it("短文から記事の下書きを作り、依頼をメモに残す。再送でも増えない", async () => {
    const shortId = crypto.randomUUID();
    unwrap(await posts.publishShort({ owner, id: shortId, body: "短文の本文" }));
    const id = crypto.randomUUID();
    const input = { owner, postId: shortId, id, request: "理由を詳しく" };
    unwrap(await posts.expandShort(input));
    expect(await posts.expandShort(input)).toMatchObject({ ok: true, value: { postId: id } });

    const article = unwrap(await posts.getPost({ actor: owner, postId: id }));
    expect(article).toMatchObject({
      kind: "article",
      body: "短文の本文",
      sourcePostId: shortId,
      isPublished: false,
      comments: [{ body: "理由を詳しく", blockIndex: null, resolvedAt: null }],
    });
    expect(article.comments).toHaveLength(1);
    expect(await posts.expandShort({ ...input, postId: id, id: shortId })).toMatchObject({
      ok: false,
      code: "invalid",
    });
  });
});

describe("公開と取り下げ", () => {
  it("公開後の編集・メモ・改稿案は、公開し直すまで公開側に出ない", async () => {
    const { postId, slug } = await createArticle();
    expect(await publicPosts.getPublicPost({ slug })).toBeNull();
    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 1 }));
    unwrap(
      await posts.saveDraft({
        actor: owner,
        postId,
        expectedRevision: 1,
        content: contentOf({
          title: "秘密の題名",
          excerpt: "秘密の概要",
          body: "秘密の本文",
          tags: ["秘密"],
        }),
      }),
    );
    unwrap(
      await comments.addComment({
        owner,
        postId,
        expectedRevision: 2,
        blockIndex: null,
        body: "秘密のメモ",
      }),
    );
    await propose({ postId, baseRevision: 2, body: "秘密の案" });

    const publicPost = await publicPosts.getPublicPost({ slug });
    expect(publicPost).toEqual({
      id: postId,
      kind: "article",
      slug,
      ...contentOf(),
      assetIds: [],
      productIds: [],
      publishedAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    const list = await publicPosts.listPublicPosts();
    expect(list).toEqual([
      {
        id: postId,
        kind: "article",
        slug,
        title: contentOf().title,
        excerpt: contentOf().excerpt,
        tags: contentOf().tags,
        shortBody: null,
        publishedAt: publicPost?.publishedAt,
        updatedAt: publicPost?.updatedAt,
      },
    ]);
    expect(await publicPosts.searchPublicPosts({ query: "秘密" })).toEqual([]);
    expect(await posts.listPosts({ actor: owner })).toMatchObject([
      {
        isPublished: true,
        hasUnpublishedChanges: true,
        openCommentCount: 1,
        pendingProposalCount: 1,
      },
    ]);
    expect(unwrap(await posts.getPublishedContent({ owner, postId }))).toEqual(contentOf());

    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 2 }));
    const republished = await publicPosts.getPublicPost({ slug });
    expect(republished).toMatchObject({
      title: "秘密の題名",
      publishedAt: publicPost?.publishedAt,
    });
    expect(Date.parse(republished?.updatedAt ?? "")).toBeGreaterThan(
      Date.parse(publicPost?.updatedAt ?? ""),
    );
  });

  it("古い版を見たままの公開を断る", async () => {
    const { postId, slug } = await createArticle();
    unwrap(
      await posts.saveDraft({
        actor: owner,
        postId,
        expectedRevision: 1,
        content: contentOf({ body: "見ていない本文" }),
      }),
    );
    expect(await posts.publishPost({ owner, postId, expectedRevision: 1 })).toMatchObject({
      ok: false,
      code: "conflict",
      currentRevision: 2,
    });
    expect(await publicPosts.getPublicPost({ slug })).toBeNull();
  });

  it("保存されていない画像を参照する原稿は公開できず、登録すると公開できる", async () => {
    const assetId = crypto.randomUUID();
    const { postId } = await createArticle({ body: `![充電器](/blog/media/${assetId})` });
    const publish = () => posts.publishPost({ owner, postId, expectedRevision: 1 });
    expect(await publish()).toMatchObject({
      ok: false,
      code: "invalid",
      error: expect.stringMatching(/.+/),
    });
    await sql`insert into blog_asset
      (id, user_id, content_hash, file_name, width, height, variants, encryption_key)
      values (${assetId}, ${ownerUser.id}, ${assetId}, 'a.png', 1, 1, '[]', 'key')`;
    expect(await publish()).toMatchObject({ ok: true });
  });

  it("取り下げると公開側から消え、同じ操作を繰り返しても結果が変わらない", async () => {
    const { postId, slug } = await createArticle();
    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 1 }));
    const published = await publicPosts.getPublicPost({ slug });
    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 1 }));
    expect(await publicPosts.getPublicPost({ slug })).toEqual(published);

    const withdrawn = await posts.withdrawPost({ owner, postId, expectedRevision: 1 });
    expect(withdrawn).toEqual({ ok: true, value: { postId, slug, revision: 1 } });
    expect(await posts.withdrawPost({ owner, postId, expectedRevision: 1 })).toEqual(withdrawn);
    expect(await publicPosts.getPublicPost({ slug })).toBeNull();
    expect(await publicPosts.listPublicPosts()).toEqual([]);
    expect(unwrap(await posts.getPublishedContent({ owner, postId }))).toBeNull();
    expect(unwrap(await posts.getPost({ actor: owner, postId }))).toMatchObject({
      isPublished: false,
      hasUnpublishedChanges: false,
      publishedAt: published?.publishedAt,
    });
  });

  it("一度公開した原稿は、取り下げても URL の変更を断る", async () => {
    const { postId } = await createArticle();
    const other = await createArticle();
    expect(await posts.changeSlug({ owner, postId, slug: "charger" })).toMatchObject({
      ok: true,
      value: { slug: "charger" },
    });
    expect(await posts.changeSlug({ owner, postId: other.postId, slug: "charger" })).toMatchObject({
      ok: false,
      code: "invalid",
    });
    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 1 }));
    unwrap(await posts.withdrawPost({ owner, postId, expectedRevision: 1 }));
    expect(await posts.changeSlug({ owner, postId, slug: "other" })).toMatchObject({
      ok: false,
      code: "invalid",
    });
  });

  it("古い版を見たままの取り下げを断り、公開を続ける", async () => {
    const { postId, slug } = await createArticle();
    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 1 }));
    unwrap(
      await posts.saveDraft({
        actor: owner,
        postId,
        expectedRevision: 1,
        content: contentOf({ body: "見ていない本文" }),
      }),
    );
    expect(await posts.withdrawPost({ owner, postId, expectedRevision: 1 })).toMatchObject({
      ok: false,
      code: "conflict",
      currentRevision: 2,
    });
    expect(await publicPosts.getPublicPost({ slug })).toMatchObject(contentOf());
    unwrap(await posts.withdrawPost({ owner, postId, expectedRevision: 2 }));
    expect(await publicPosts.getPublicPost({ slug })).toBeNull();
  });

  it("公開を許可したエージェントは、公開・取り下げ・削除を持ち主と同じ検査のもとで行える", async () => {
    const { postId, slug } = await createArticle();
    const target = { owner: publisherAgent, postId, expectedRevision: 1 };
    unwrap(await posts.publishPost(target));
    expect(await publicPosts.getPublicPost({ slug })).toMatchObject(contentOf());
    expect(await posts.deletePost({ ...target, expectedPublished: false })).toMatchObject({
      ok: false,
      code: "invalid",
    });
    unwrap(await posts.withdrawPost(target));
    expect(await publicPosts.getPublicPost({ slug })).toBeNull();
    unwrap(await posts.deletePost({ ...target, expectedPublished: false }));
    expect(await posts.listPosts({ actor: owner })).toEqual([]);

    const broken = await createArticle({ body: `![写真](/blog/media/${crypto.randomUUID()})` });
    expect(await posts.publishPost({ ...target, postId: broken.postId })).toMatchObject({
      ok: false,
      code: "invalid",
    });
  });

  it("検索は記号を文字として扱い、題名・概要・本文・タグから探す", async () => {
    const { postId } = await createArticle({
      title: "100%充電",
      excerpt: "概要だけの語",
      body: "path\\to_file",
      tags: ["USB-C"],
    });
    const { postId: otherId } = await createArticle({ title: "1000 充電", body: "pathXtoXfile" });
    for (const id of [postId, otherId]) {
      unwrap(await posts.publishPost({ owner, postId: id, expectedRevision: 1 }));
    }
    for (const query of ["0%", "概要だけ", "PATH\\TO", "o_f", "usb-c"]) {
      const found = await publicPosts.searchPublicPosts({ query });
      expect({ query, ids: found.map(({ id }) => id) }).toEqual({ query, ids: [postId] });
    }
    expect(await publicPosts.searchPublicPosts({ query: " \0 " })).toEqual([]);
  });
});

describe("原稿の削除", () => {
  const remove = ({
    postId,
    expectedRevision = 1,
    expectedPublished = false,
  }: {
    postId: string;
    expectedRevision?: number;
    expectedPublished?: boolean;
  }) => posts.deletePost({ owner, postId, expectedRevision, expectedPublished });

  it("公開したことのない下書きだけを消し、ほかの原稿を残す", async () => {
    const { postId } = await createArticle();
    const other = await createArticle();
    expect(await remove({ postId })).toEqual({ ok: true, value: null });
    expect(await posts.getPost({ actor: owner, postId })).toMatchObject({ code: "not-found" });
    expect((await posts.listPosts({ actor: owner })).map(({ id }) => id)).toEqual([other.postId]);
    expect(await remove({ postId })).toMatchObject({ ok: false, code: "not-found" });
  });

  it("取り下げた原稿を関連する行ごと消し、そこから作った記事は残す", async () => {
    const { postId, slug } = await createArticle();
    const productId = `product-${crypto.randomUUID()}`;
    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 1 }));
    unwrap(
      await comments.addComment({
        owner,
        postId,
        expectedRevision: 1,
        blockIndex: null,
        body: "メモ",
      }),
    );
    await propose({ postId, baseRevision: 1, body: "案" });
    await sql`insert into blog_product (id, user_id, name, links)
      values (${productId}, ${ownerUser.id}, '充電器', '[]')`;
    await sql`insert into blog_product_click (post_id, product_id, provider, day, count)
      values (${postId}, ${productId}, 'shop', '2026-12-30', 1)`;
    const derived = unwrap(
      await posts.createPost({
        actor: owner,
        id: crypto.randomUUID(),
        kind: "article",
        content: contentOf({ title: "続き" }),
        sourcePostId: postId,
      }),
    );

    unwrap(await posts.withdrawPost({ owner, postId, expectedRevision: 1 }));
    expect(await remove({ postId })).toEqual({ ok: true, value: null });

    const [left] = await sql`select
      (select count(*)::int from blog_post where id = ${postId}) as posts,
      (select count(*)::int from blog_revision where post_id = ${postId}) as revisions,
      (select count(*)::int from blog_comment where post_id = ${postId}) as comments,
      (select count(*)::int from blog_proposal where post_id = ${postId}) as proposals,
      (select count(*)::int from blog_product_click where post_id = ${postId}) as clicks`;
    expect(left).toEqual({ posts: 0, revisions: 0, comments: 0, proposals: 0, clicks: 0 });
    expect(await sql`select id from blog_product where id = ${productId}`).toHaveLength(1);
    expect(await publicPosts.getPublicPost({ slug })).toBeNull();
    expect(unwrap(await posts.getPost({ actor: owner, postId: derived.postId }))).toMatchObject({
      title: "続き",
      sourcePostId: null,
    });
  });

  it.each([
    false,
    true,
  ])("公開中の原稿は expectedPublished: %s でも消さない", async (expectedPublished) => {
    const { postId, slug } = await createArticle();
    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 1 }));
    expect(await remove({ postId, expectedPublished })).toMatchObject({
      ok: false,
      code: "invalid",
      error: expect.stringContaining("取り下げ"),
    });
    expect(await publicPosts.getPublicPost({ slug })).toMatchObject(contentOf());
    expect(await revisionNumbers(postId)).toEqual([1]);
  });

  it("公開中と思っている呼び出しでは、取り下げ済みの原稿も消さない", async () => {
    const { postId } = await createArticle();
    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 1 }));
    unwrap(await posts.withdrawPost({ owner, postId, expectedRevision: 1 }));
    expect(await remove({ postId, expectedPublished: true })).toMatchObject({
      ok: false,
      code: "invalid",
    });
    expect(unwrap(await posts.getPost({ actor: owner, postId }))).toMatchObject(contentOf());
  });

  it("古い版を見たままの削除を断る", async () => {
    const { postId } = await createArticle();
    const content = contentOf({ body: "見ていない本文" });
    unwrap(await posts.saveDraft({ actor: owner, postId, expectedRevision: 1, content }));
    expect(await remove({ postId, expectedRevision: 1 })).toMatchObject({
      ok: false,
      code: "conflict",
      currentRevision: 2,
    });
    expect(unwrap(await posts.getPost({ actor: owner, postId }))).toMatchObject({
      ...content,
      revision: 2,
    });
  });

  it.each([
    { change: "公開", code: "invalid" },
    { change: "保存", code: "conflict" },
  ])("別の画面の$changeが commit される直前の削除は、待ってから断る", async ({ change, code }) => {
    if (!admin) throw new Error("一時 DB の外から見る接続がありません");
    const observer = admin;
    const { postId } = await createArticle();
    let removed: ReturnType<typeof remove> | undefined;
    await sql.begin(async (tx) => {
      if (change === "公開") {
        await tx`update blog_post set published_at = now(), published_revision_id =
          (select id from blog_revision where post_id = ${postId}) where id = ${postId}`;
      } else {
        await tx`update blog_post set body = '別の画面の本文', revision = 2 where id = ${postId}`;
        await tx`insert into blog_revision (id, post_id, number, title, excerpt, body, origin)
          values (${crypto.randomUUID()}, ${postId}, 2, '', '', '別の画面の本文', 'owner')`;
      }
      removed = remove({ postId });
      await vi.waitFor(async () => {
        const waiting = await observer`select 1 from pg_stat_activity
          where datname = ${databaseName} and wait_event_type = 'Lock'`;
        expect(waiting).toHaveLength(1);
      }, 5_000);
    });
    expect(await removed).toMatchObject({ ok: false, code });
    expect(unwrap(await posts.getPost({ actor: owner, postId }))).toMatchObject(
      change === "公開" ? { isPublished: true } : { body: "別の画面の本文", revision: 2 },
    );
  });

  it("別の持ち主とそのエージェントは、公開中でも取り下げ後でも操作できない", async () => {
    const { postId, slug } = await createArticle();
    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 1 }));
    const attempt = () =>
      Promise.all(
        [visitor, visitorPublisherAgent].flatMap((stranger) => {
          const target = { owner: stranger, postId, expectedRevision: 1 };
          return [
            posts.publishPost(target),
            posts.withdrawPost(target),
            posts.deletePost({ ...target, expectedPublished: false }),
          ];
        }),
      );
    const expectNotFound = (results: Awaited<ReturnType<typeof attempt>>) => {
      expect(results).toHaveLength(6);
      for (const result of results) {
        expect(result).toMatchObject({ ok: false, code: "not-found" });
        // 他人の原稿があることも、その版も知らせない
        expect(result).not.toHaveProperty("currentRevision");
      }
    };
    expectNotFound(await attempt());
    expect(await publicPosts.getPublicPost({ slug })).toMatchObject(contentOf());
    unwrap(await posts.withdrawPost({ owner, postId, expectedRevision: 1 }));
    expectNotFound(await attempt());
    expect(unwrap(await posts.getPost({ actor: owner, postId }))).toMatchObject({
      ...contentOf(),
      isPublished: false,
    });
  });
});

describe("版の復元", () => {
  it("過去の版を新しい版として戻し、履歴も公開中の版も変えない", async () => {
    const { postId, slug } = await createArticle();
    const [first] = unwrap(await posts.listRevisions({ owner, postId }));
    unwrap(
      await posts.saveDraft({
        actor: owner,
        postId,
        expectedRevision: 1,
        content: contentOf({ body: "書き直し" }),
      }),
    );
    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 2 }));
    const restore = { owner, postId, revisionId: first.id };
    expect(await posts.restoreRevision({ ...restore, expectedRevision: 1 })).toMatchObject({
      ok: false,
      code: "conflict",
    });
    unwrap(await posts.restoreRevision({ ...restore, expectedRevision: 2 }));
    expect(unwrap(await posts.getPost({ actor: owner, postId }))).toMatchObject({
      ...contentOf(),
      revision: 3,
    });
    expect(unwrap(await posts.listRevisions({ owner, postId }))).toMatchObject([
      { number: 3, origin: "restore", isPublished: false },
      { number: 2, origin: "owner", isPublished: true },
      { number: 1, origin: "owner", isPublished: false },
    ]);
    expect((await publicPosts.getPublicPost({ slug }))?.body).toBe("書き直し");
  });
});

describe("エージェントの書き込み", () => {
  it("自分の下書きは保存でき、持ち主が編集したあとは上書きできない", async () => {
    const { postId } = await createAgentArticle();
    const save = ({ expectedRevision, body }: { expectedRevision: number; body: string }) =>
      posts.saveDraft({ actor: agent, postId, expectedRevision, content: contentOf({ body }) });
    unwrap(await save({ expectedRevision: 1, body: "エージェントの追記" }));
    unwrap(
      await posts.saveDraft({
        actor: owner,
        postId,
        expectedRevision: 2,
        content: contentOf({ body: "持ち主の編集" }),
      }),
    );
    for (const expectedRevision of [2, 3]) {
      expect(await save({ expectedRevision, body: "上書き" })).toMatchObject({
        ok: false,
        code: "forbidden",
        error: expect.stringContaining("改稿案"),
      });
    }
    expect(unwrap(await posts.getPost({ actor: agent, postId })).body).toBe("持ち主の編集");
  });

  it("持ち主が編集していなくても、一度公開した原稿は上書きできない", async () => {
    const { postId } = await createAgentArticle();
    unwrap(await posts.publishPost({ owner, postId, expectedRevision: 1 }));
    unwrap(await posts.withdrawPost({ owner, postId, expectedRevision: 1 }));
    expect(
      await posts.saveDraft({
        actor: agent,
        postId,
        expectedRevision: 1,
        content: contentOf({ body: "上書き" }),
      }),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });
});

describe("改稿案", () => {
  it("同時に出した案を両方残し、片方の反映後はもう片方を stale にする", async () => {
    const { postId } = await createArticle();
    const [first, second] = await Promise.all(
      ["案 1", "案 2"].map((body) => propose({ postId, baseRevision: 1, body })),
    );
    const detail = unwrap(await posts.getPost({ actor: owner, postId }));
    expect(detail.proposals.map(({ id }) => id).sort()).toEqual([first, second].sort());
    expect(detail.proposals[0].agentName).toBe("手元の CLI");

    expect(
      await proposals.acceptProposal({
        owner,
        proposalId: first,
        expectedRevision: 1,
        replaceNewerDraft: false,
      }),
    ).toEqual({ ok: true, value: { revision: 2 } });
    const acceptSecond = (options: { expectedRevision: number; replaceNewerDraft: boolean }) =>
      proposals.acceptProposal({ owner, proposalId: second, ...options });
    expect(await acceptSecond({ expectedRevision: 1, replaceNewerDraft: true })).toMatchObject({
      ok: false,
      code: "conflict",
      currentRevision: 2,
    });
    expect(await acceptSecond({ expectedRevision: 2, replaceNewerDraft: false })).toMatchObject({
      ok: false,
      code: "stale",
      currentRevision: 2,
    });
    expect(await acceptSecond({ expectedRevision: 2, replaceNewerDraft: true })).toEqual({
      ok: true,
      value: { revision: 3 },
    });
    expect(unwrap(await posts.getPost({ actor: owner, postId }))).toMatchObject({
      body: "案 2",
      proposals: [],
    });
  });

  it("同じ案を同時に反映しても 1 回だけ反映する", async () => {
    const { postId } = await createArticle();
    const proposalId = await propose({ postId, baseRevision: 1, body: "案" });
    const accept = (expectedRevision: number) =>
      proposals.acceptProposal({ owner, proposalId, expectedRevision, replaceNewerDraft: true });
    const results = await Promise.all([accept(1), accept(1)]);
    expect(results.filter(({ ok }) => ok)).toHaveLength(1);
    expect(await accept(2)).toMatchObject({ ok: false, code: "conflict", currentRevision: 2 });
    expect(await revisionNumbers(postId)).toEqual([2, 1]);
    expect(await proposals.rejectProposal({ owner, proposalId })).toMatchObject({
      ok: false,
      code: "conflict",
    });
  });

  it("古い版を元にした案を断る", async () => {
    const { postId } = await createArticle();
    unwrap(
      await posts.saveDraft({
        actor: owner,
        postId,
        expectedRevision: 1,
        content: contentOf({ body: "先に進んだ下書き" }),
      }),
    );
    expect(
      await proposals.createProposal({
        agent,
        postId,
        baseRevision: 1,
        content: contentOf({ body: "案" }),
        note: "",
        commentIds: [],
      }),
    ).toMatchObject({ ok: false, code: "stale", currentRevision: 2 });
  });

  it("反映すると同じ記事のメモだけを解決済みにし、却下では下書きもメモも変えない", async () => {
    const { postId } = await createArticle();
    const other = await createArticle();
    const addNote = async (id: string) =>
      unwrap(
        await comments.addComment({
          owner,
          postId: id,
          expectedRevision: 1,
          blockIndex: null,
          body: "直して",
        }),
      ).id;
    const target = await addNote(postId);
    const untouched = await addNote(postId);
    const foreign = await addNote(other.postId);

    const rejected = await propose({
      postId,
      baseRevision: 1,
      body: "却下する案",
      commentIds: [target],
    });
    unwrap(await proposals.rejectProposal({ owner, proposalId: rejected }));
    unwrap(await proposals.rejectProposal({ owner, proposalId: rejected }));
    expect(unwrap(await posts.getPost({ actor: owner, postId }))).toMatchObject({
      revision: 1,
      proposals: [],
      comments: [{ resolvedAt: null }, { resolvedAt: null }],
    });

    const proposalId = await propose({
      postId,
      baseRevision: 1,
      body: "反映する案",
      commentIds: [target, foreign],
    });
    unwrap(
      await proposals.acceptProposal({
        owner,
        proposalId,
        expectedRevision: 1,
        replaceNewerDraft: false,
      }),
    );
    const open = await sql`select id from blog_comment where resolved_at is null order by id`;
    expect(open.map(({ id }) => id)).toEqual([untouched, foreign].sort());
  });
});

describe("修正メモ", () => {
  it("今の本文の段落を写し、古い版や無い段落へのメモを断る", async () => {
    const { postId } = await createArticle();
    const add = (options: { expectedRevision: number; blockIndex: number }) =>
      comments.addComment({ owner, postId, body: "直して", ...options });
    const comment = unwrap(await add({ expectedRevision: 1, blockIndex: 1 }));
    expect(comment).toMatchObject({ revision: 1, blockIndex: 1, quote: "次の段落" });
    expect(await add({ expectedRevision: 1, blockIndex: 9 })).toMatchObject({
      ok: false,
      code: "invalid",
    });
    unwrap(
      await posts.saveDraft({
        actor: owner,
        postId,
        expectedRevision: 1,
        content: contentOf({ body: "書き直し" }),
      }),
    );
    expect(await add({ expectedRevision: 1, blockIndex: 0 })).toMatchObject({
      ok: false,
      code: "conflict",
      currentRevision: 2,
    });

    const resolve = (resolved: boolean) =>
      comments.setCommentResolved({ owner, commentId: comment.id, resolved });
    unwrap(await resolve(true));
    expect(unwrap(await posts.getPost({ actor: owner, postId })).comments[0].resolvedAt).toEqual(
      expect.any(String),
    );
    unwrap(await resolve(false));
    expect(unwrap(await posts.getPost({ actor: owner, postId })).comments[0].resolvedAt).toBeNull();
  });
});

describe("別の利用者", () => {
  it("他人の原稿は読めず、どの操作でも見つからない扱いにする", async () => {
    const { postId } = await createArticle();
    const [revision] = unwrap(await posts.listRevisions({ owner, postId }));
    const { id: commentId } = unwrap(
      await comments.addComment({
        owner,
        postId,
        expectedRevision: 1,
        blockIndex: null,
        body: "メモ",
      }),
    );
    const proposalId = await propose({ postId, baseRevision: 1, body: "案" });
    const asVisitor = { owner: visitor, postId };
    const content = contentOf({ body: "書き換え" });

    const results = await Promise.all([
      posts.getPost({ actor: visitor, postId }),
      posts.saveDraft({ actor: visitor, postId, expectedRevision: 1, content }),
      posts.saveDraft({ actor: visitorAgent, postId, expectedRevision: 1, content }),
      posts.changeSlug({ ...asVisitor, slug: "taken-over" }),
      posts.publishPost({ ...asVisitor, expectedRevision: 1 }),
      posts.withdrawPost({ ...asVisitor, expectedRevision: 1 }),
      posts.deletePost({ ...asVisitor, expectedRevision: 1, expectedPublished: false }),
      posts.listRevisions(asVisitor),
      posts.getRevisionContent({ ...asVisitor, revisionId: revision.id }),
      posts.getPublishedContent(asVisitor),
      posts.restoreRevision({ ...asVisitor, revisionId: revision.id, expectedRevision: 1 }),
      posts.expandShort({ ...asVisitor, id: crypto.randomUUID(), request: "詳しく" }),
      posts.createPost({
        actor: visitor,
        id: crypto.randomUUID(),
        kind: "article",
        content,
        sourcePostId: postId,
      }),
      comments.addComment({ ...asVisitor, expectedRevision: 1, blockIndex: null, body: "メモ" }),
      comments.setCommentResolved({ owner: visitor, commentId, resolved: true }),
      proposals.createProposal({
        agent: visitorAgent,
        postId,
        baseRevision: 1,
        content,
        note: "",
        commentIds: [],
      }),
      proposals.acceptProposal({
        owner: visitor,
        proposalId,
        expectedRevision: 1,
        replaceNewerDraft: true,
      }),
      proposals.rejectProposal({ owner: visitor, proposalId }),
    ]);
    expect(results.map((result) => (result.ok ? "ok" : result.code))).toEqual(
      results.map(() => "not-found"),
    );
    expect(await posts.listPosts({ actor: visitor })).toEqual([]);
    expect(unwrap(await posts.getPost({ actor: owner, postId }))).toMatchObject({
      ...contentOf(),
      revision: 1,
      comments: [{ resolvedAt: null }],
      proposals: [{ id: proposalId }],
    });
  });
});

describe("Server Actions", () => {
  it("未ログイン、未確認メール、別のアカウント、OWNER_EMAILS 空では、どの action も断る", async () => {
    const { postId } = await createArticle();
    const cases = [
      { user: null, ownerEmails: ownerUser.email, code: "unauthenticated" },
      {
        user: { ...ownerUser, emailVerified: false },
        ownerEmails: ownerUser.email,
        code: "forbidden",
      },
      {
        user: { ...visitorUser, emailVerified: true },
        ownerEmails: ownerUser.email,
        code: "forbidden",
      },
      { user: { ...ownerUser, emailVerified: true }, ownerEmails: "", code: "forbidden" },
    ];
    for (const { user, ownerEmails, code } of cases) {
      sessionState.current = user;
      vi.stubEnv("OWNER_EMAILS", ownerEmails);
      for (const [name, action] of Object.entries(actions)) {
        const result = await (action as (input: unknown) => Promise<BlogResult<unknown>>)({
          postId,
          id: crypto.randomUUID(),
          body: "本文",
          expectedRevision: 1,
          expectedPublished: false,
        });
        expect({ name, result }).toMatchObject({ name, result: { ok: false, code } });
      }
    }
    expect(cacheCalls.updateTag).toEqual([]);
    expect(await publicPosts.listPublicPosts()).toEqual([]);
  });

  it("形の違う入力を断り、公開内容が変わる操作だけキャッシュを無効にする", async () => {
    const id = crypto.randomUUID();
    expect(
      await actions.createPostAction({
        id: "not-a-uuid",
        kind: "article",
        content: contentOf(),
      }),
    ).toMatchObject({ ok: false, code: "invalid" });

    unwrap(await actions.createPostAction({ id, kind: "article", content: contentOf() }));
    unwrap(
      await actions.saveDraftAction({
        postId: id,
        expectedRevision: 1,
        content: contentOf({ body: "二版" }),
      }),
    );
    expect(await actions.publishPostAction({ postId: id, expectedRevision: 1 })).toMatchObject({
      code: "conflict",
    });
    expect(cacheCalls.updateTag).toEqual([]);
    unwrap(await actions.publishPostAction({ postId: id, expectedRevision: 2 }));
    expect(cacheCalls.updateTag).toEqual(["blog-public"]);
    unwrap(await actions.withdrawPostAction({ postId: id, expectedRevision: 2 }));
    expect(cacheCalls.updateTag).toEqual(["blog-public", "blog-public"]);
  });

  it("短文の公開を再送しても 1 件のままで、取り下げを巻き戻さない", async () => {
    const input = { id: crypto.randomUUID(), body: "今日の短文" };
    const [first, second] = await Promise.all([
      actions.quickPublishAction(input),
      actions.quickPublishAction(input),
    ]);
    expect(first).toMatchObject({ ok: true, value: { postId: input.id, revision: 1 } });
    expect(second).toEqual(first);
    expect(await publicPosts.listPublicPosts()).toMatchObject([
      { kind: "short", shortBody: "今日の短文" },
    ]);
    expect(await actions.quickPublishAction({ ...input, body: "書き直した短文" })).toMatchObject({
      ok: false,
      code: "conflict",
    });

    unwrap(await actions.withdrawPostAction({ postId: input.id, expectedRevision: 1 }));
    // 公開に戻さず、公開できたとも伝えない
    expect(await actions.quickPublishAction(input)).toMatchObject({ ok: false, code: "conflict" });
    expect(await publicPosts.listPublicPosts()).toEqual([]);
  });

  it("削除後に同じ短文を再送しても再公開しない",async()=>{
    const input={id:crypto.randomUUID(),body:"削除する短文"};
    const {postId,revision:expectedRevision}=unwrap(await actions.quickPublishAction(input));
    unwrap(await actions.withdrawPostAction({postId,expectedRevision}));
    unwrap(await actions.deletePostAction({postId,expectedRevision,expectedPublished:false}));
    expect(await actions.quickPublishAction(input)).toMatchObject({ok:false,code:"conflict"});
    expect(await publicPosts.listPublicPosts()).toEqual([]);
  });

  describe("短文の公開の取り消し", () => {
    async function publishShort({ body = "取り消す短文" }: { body?: string } = {}) {
      const input = { id: crypto.randomUUID(), body };
      const { revision } = unwrap(await actions.quickPublishAction(input));
      return { input, undo: { postId: input.id, publishedRevision: revision } };
    }

    async function saveElsewhere({ postId, body }: { postId: string; body: string }) {
      const content = { title: "", excerpt: "", body, tags: [] };
      return unwrap(await actions.saveDraftAction({ postId, expectedRevision: 1, content }));
    }

    async function publishElsewhere({ postId, body }: { postId: string; body: string }) {
      const { revision } = await saveElsewhere({ postId, body });
      unwrap(await actions.publishPostAction({ postId, expectedRevision: revision }));
    }

    const publicBodies = async () =>
      (await publicPosts.listPublicPosts()).map(({ shortBody }) => shortBody);

    it("公開をやめ、同じ取り消しを再送しても成功のままにする", async () => {
      const { undo } = await publishShort();
      cacheCalls.updateTag.length = 0;
      const undone = await actions.undoPublishAction(undo);
      expect(undone).toMatchObject({ ok: true, value: { postId: undo.postId } });
      expect(await actions.undoPublishAction(undo)).toEqual(undone);
      expect(await publicBodies()).toEqual([]);
      expect(cacheCalls.updateTag).toContain("blog-public");
    });

    it("別の画面で更新が公開されていたら、取り下げずに conflict を返す", async () => {
      const { undo } = await publishShort();
      await publishElsewhere({ postId: undo.postId, body: "別の画面の更新" });
      cacheCalls.updateTag.length = 0;
      expect(await actions.undoPublishAction(undo)).toMatchObject({
        ok: false,
        code: "conflict",
        error: expect.stringContaining("別の画面"),
      });
      expect(await publicBodies()).toEqual(["別の画面の更新"]);
      expect(cacheCalls.updateTag).toEqual([]);

      unwrap(await actions.withdrawPostAction({ postId: undo.postId, expectedRevision: 2 }));
      expect(await publicBodies()).toEqual([]);
    });

    it("応答が届かず再送した短文も、自分が公開した版だけを取り消す", async () => {
      const edited = await publishShort({ body: "下書きだけ直された短文" });
      await saveElsewhere({ postId: edited.input.id, body: "未公開の直し" });
      const updated = await publishShort({ body: "更新が公開された短文" });
      await publishElsewhere({ postId: updated.input.id, body: "別の画面の更新" });

      const undoAfterResend = async ({ id, body }: { id: string; body: string }) => {
        const { revision } = unwrap(await actions.quickPublishAction({ id, body }));
        return actions.undoPublishAction({ postId: id, publishedRevision: revision });
      };
      expect(await undoAfterResend(edited.input)).toMatchObject({ ok: true });
      expect(await undoAfterResend(updated.input)).toMatchObject({ ok: false, code: "conflict" });
      expect(await publicBodies()).toEqual(["別の画面の更新"]);
    });

    it("更新の公開が commit される直前に取り消しても、新しい版を取り下げない", async () => {
      if (!admin) throw new Error("一時 DB の外から見る接続がありません");
      const observer = admin;
      const { undo } = await publishShort();
      const revisionId = crypto.randomUUID();
      let undone: ReturnType<typeof actions.undoPublishAction> | undefined;
      await sql.begin(async (tx) => {
        await tx`insert into blog_revision (id, post_id, number, title, excerpt, body, origin)
          values (${revisionId}, ${undo.postId}, 2, '', '', '別の画面の更新', 'owner')`;
        await tx`update blog_post set body = '別の画面の更新', revision = 2,
          published_revision_id = ${revisionId} where id = ${undo.postId}`;
        undone = actions.undoPublishAction(undo);
        await vi.waitFor(async () => {
          const waiting = await observer`select 1 from pg_stat_activity
            where datname = ${databaseName} and wait_event_type = 'Lock'`;
          expect(waiting).toHaveLength(1);
        }, 5_000);
      });
      expect(await undone).toMatchObject({ ok: false, code: "conflict" });
      expect(await publicBodies()).toEqual(["別の画面の更新"]);
    });

    it("ほかの持ち主の短文は取り消せない", async () => {
      const { undo } = await publishShort();
      expect(
        await posts.undoPublish({ owner: visitor, ...undo }),
      ).toMatchObject({ ok: false, code: "not-found" });
      expect(await publicBodies()).toEqual(["取り消す短文"]);
    });
  });

  it("公開できない短文では原稿を作らず、直して同じ id で公開できる", async () => {
    const id = crypto.randomUUID();
    const broken = `![写真](/blog/media/${crypto.randomUUID()})`;
    expect(await actions.quickPublishAction({ id, body: broken })).toMatchObject({
      ok: false,
      code: "invalid",
    });
    expect(await posts.listPosts({ actor: owner })).toEqual([]);
    unwrap(await actions.quickPublishAction({ id, body: "直した短文" }));
  });

  describe("応答が届かなかった短文を直して送り直す", () => {
    const sent = "端末 1 が送った本文";
    const rewritten = "端末 1 が直した本文";

    const resend = ({ id, body = rewritten }: { id: string; body?: string }) =>
      actions.quickPublishAction({ id, body, unconfirmedBodies: [sent] });

    async function publishFirst({ body = sent }: { body?: string } = {}) {
      const id = crypto.randomUUID();
      unwrap(await actions.quickPublishAction({ id, body }));
      return id;
    }

    const readPost = async (id: string) => unwrap(await posts.getPost({ actor: owner, postId: id }));

    const publicBodies = async () =>
      (await publicPosts.listPublicPosts()).map(({ shortBody }) => shortBody);

    const editElsewhere = async (id: string, content: Partial<BlogContent>) =>
      unwrap(
        await actions.saveDraftAction({
          postId: id,
          expectedRevision: 1,
          content: { title: "", excerpt: "", body: sent, tags: [], ...content },
        }),
      );

    it.each<[string, Partial<BlogContent>]>([
      ["本文", { body: "別の画面で直した本文" }],
      ["題名", { title: "別の画面で付けた題名" }],
      ["概要", { excerpt: "別の画面で付けた概要" }],
      ["タグ", { tags: ["別の画面"] }],
    ])("別の画面で%sを変えた下書きと、公開中の本文を変えない", async (_name, content) => {
      const id = await publishFirst();
      await editElsewhere(id, content);
      const before = await readPost(id);
      cacheCalls.updateTag.length = 0;

      expect(await resend({ id })).toMatchObject({ ok: false, code: "conflict" });
      expect(await readPost(id)).toEqual(before);
      expect(await publicBodies()).toEqual([sent]);
      expect(cacheCalls.updateTag).toEqual([]);
    });

    it.each<[string, Partial<BlogContent>]>([
      ["本文", { body: "別の画面で直した本文" }],
      ["題名", { title: "別の画面で付けた題名" }],
    ])("別の画面で%sを変えて公開した短文を変えない", async (_name, content) => {
      const id = await publishFirst();
      const { revision } = await editElsewhere(id, content);
      unwrap(await actions.publishPostAction({ postId: id, expectedRevision: revision }));
      const before = await readPost(id);

      expect(await resend({ id })).toMatchObject({ ok: false, code: "conflict" });
      expect(await readPost(id)).toEqual(before);
    });

    it("別の画面で取り下げた短文を公開に戻さない", async () => {
      const id = await publishFirst();
      unwrap(await actions.withdrawPostAction({ postId: id, expectedRevision: 1 }));
      const before = await readPost(id);

      expect(await resend({ id })).toMatchObject({ ok: false, code: "conflict" });
      expect(await readPost(id)).toEqual(before);
      expect(await publicBodies()).toEqual([]);
    });

    it("手付かずなら直した本文で公開し、もう一度送っても結果も公開日時も変わらない", async () => {
      const id = await publishFirst();
      const first = await resend({ id });
      expect(first).toMatchObject({ ok: true, value: { postId: id, revision: 2 } });
      const after = await publicPosts.listPublicPosts();
      expect(after).toMatchObject([{ id, shortBody: rewritten }]);

      expect(await resend({ id })).toEqual(first);
      expect(await publicPosts.listPublicPosts()).toEqual(after);
      expect(await revisionNumbers(id)).toEqual([2, 1]);
    });

    it("前の送信が届いていなければ、直した本文で 1 件だけ公開する", async () => {
      const id = crypto.randomUUID();
      const first = await resend({ id });
      expect(first).toMatchObject({ ok: true, value: { postId: id, revision: 1 } });
      expect(await resend({ id })).toEqual(first);
      expect(await publicBodies()).toEqual([rewritten]);

      // 遅れて届いた前の送信は、直した本文を戻さない
      expect(await actions.quickPublishAction({ id, body: sent })).toMatchObject({
        code: "conflict",
      });
      expect(await publicBodies()).toEqual([rewritten]);
    });

    it("2 度直したときは、どちらの送信が届いていても最後の本文で公開する", async () => {
      const unconfirmedBodies = [sent, rewritten];
      for (const arrived of unconfirmedBodies) {
        const id = await publishFirst({ body: arrived });
        unwrap(await actions.quickPublishAction({ id, body: "最後の本文", unconfirmedBodies }));
      }
      expect(await publicBodies()).toEqual(["最後の本文", "最後の本文"]);
    });

    it("直した本文を最初の本文に戻しても、届いている本文を差し替える", async () => {
      const id = await publishFirst();
      unwrap(await resend({ id }));
      unwrap(
        await actions.quickPublishAction({
          id,
          body: sent,
          unconfirmedBodies: [sent, rewritten],
        }),
      );
      expect(await publicBodies()).toEqual([sent]);
    });

    it("写真つきの短文も、手付かずなら差し替え、別の画面で変えていれば残す", async () => {
      const assetId = crypto.randomUUID();
      await sql`insert into blog_asset
        (id, user_id, content_hash, file_name, width, height, variants, encryption_key)
        values (${assetId}, ${ownerUser.id}, ${assetId}, 'a.png', 1, 1, '[]', 'key')`;
      const photo = `![テスター](/blog/media/${assetId})`;
      const input = {
        body: `直した文\n\n${photo}`,
        unconfirmedBodies: [`${sent}\n\n${photo}`],
      };
      const untouched = await publishFirst({ body: `${sent}\n\n${photo}` });
      unwrap(await actions.quickPublishAction({ id: untouched, ...input }));
      expect(await publicBodies()).toEqual([input.body]);

      const edited = await publishFirst({ body: `${sent}\n\n${photo}` });
      await editElsewhere(edited, { body: "写真を外した本文" });
      const before = await readPost(edited);
      expect(await actions.quickPublishAction({ id: edited, ...input })).toMatchObject({
        ok: false,
        code: "conflict",
      });
      expect(await readPost(edited)).toEqual(before);
    });

    it("直した本文が公開できない内容なら、届いていた短文を変えない", async () => {
      const id = await publishFirst();
      const before = await readPost(id);
      const body = `![写真](/blog/media/${crypto.randomUUID()})`;
      expect(await resend({ id, body })).toMatchObject({ ok: false, code: "invalid" });
      expect(await readPost(id)).toEqual(before);
      expect(await publicBodies()).toEqual([sent]);
    });

    it("別の持ち主の短文は変えない", async () => {
      const id = crypto.randomUUID();
      unwrap(await posts.publishShort({ owner: visitor, id, body: sent }));
      const result = await resend({ id });
      expect(result).toMatchObject({ ok: false, code: "conflict" });
      expect(result).not.toHaveProperty("currentRevision", expect.anything());
      expect(await publicBodies()).toEqual([sent]);
    });

    it("同時に再送しても 1 度だけ差し替える", async () => {
      const id = await publishFirst();
      const [first, second] = await Promise.all([resend({ id }), resend({ id })]);
      expect(first).toMatchObject({ ok: true, value: { postId: id, revision: 2 } });
      expect(second).toEqual(first);
      expect(await revisionNumbers(id)).toEqual([2, 1]);
      expect(await publicBodies()).toEqual([rewritten]);
    });

    it("再送と別の画面の保存や取り下げが重なっても、後から来た再送が打ち消さない", async () => {
      if (!admin) throw new Error("一時 DB の外から見る接続がありません");
      const observer = admin;
      for (const change of ["save", "withdraw"] as const) {
        const id = await publishFirst();
        // 別の画面の変更が commit される直前に再送が届いた状態を作る
        let resent: ReturnType<typeof resend> | undefined;
        await sql.begin(async (tx) => {
          if (change === "save") {
            await tx`update blog_post set body = '別の画面の本文', revision = 2 where id = ${id}`;
            await tx`insert into blog_revision (id, post_id, number, title, excerpt, body, origin)
              values (${crypto.randomUUID()}, ${id}, 2, '', '', '別の画面の本文', 'owner')`;
          } else {
            await tx`update blog_post set published_revision_id = null where id = ${id}`;
          }
          resent = resend({ id });
          await vi.waitFor(async () => {
            const waiting = await observer`select 1 from pg_stat_activity
              where datname = ${databaseName} and wait_event_type = 'Lock'`;
            expect(waiting).toHaveLength(1);
          }, 5_000);
        });
        expect(await resent).toMatchObject({ ok: false, code: "conflict" });
        expect(await readPost(id)).toMatchObject(
          change === "save" ? { body: "別の画面の本文", revision: 2 } : { isPublished: false },
        );
      }
    });
  });

  it("DB の失敗を成功や 404 と混ぜず、ログに本文を残さない", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await sql`alter table blog_post rename to blog_post_broken`;
    try {
      expect(
        await actions.createPostAction({
          id: crypto.randomUUID(),
          kind: "article",
          content: contentOf({ body: "漏れてはいけない本文" }),
        }),
      ).toMatchObject({ ok: false, code: "unavailable" });
      await expect(publicPosts.listPublicPosts()).rejects.toThrow();
      await expect(publicPosts.getPublicPost({ slug: "charger" })).rejects.toThrow();
    } finally {
      await sql`alter table blog_post_broken rename to blog_post`;
    }
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).toContain("42P01");
    expect(JSON.stringify(log.mock.calls)).not.toContain("漏れてはいけない本文");
  });
});
