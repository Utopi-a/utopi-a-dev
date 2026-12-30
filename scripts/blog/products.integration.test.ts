import { readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BlogProductLink } from "@/db/schema/blog";
import type { OwnerActor } from "@/features/blog/model";

// 認証（better-auth のセッション）と Next.js の実行環境だけを差し替え、DB は本物を使う
type SessionUser = { id: string; email: string };
const sessionState = vi.hoisted(() => ({ current: null as null | SessionUser }));
const cacheState = vi.hoisted(() => ({ updatedTags: [] as string[] }));

vi.mock("@/features/auth/get-session/get-session", () => ({
  getSession: async () =>
    sessionState.current && { user: { ...sessionState.current, emailVerified: true } },
}));

vi.mock("next/cache", () => ({
  updateTag: (tag: string) => {
    cacheState.updatedTags.push(tag);
  },
}));

const databaseName = `blog_products_integration_${crypto.randomUUID().replaceAll("-", "")}`;
let admin: ReturnType<typeof postgres> | undefined;
let sql: ReturnType<typeof postgres>;
let databaseCreated = false;
let getDb: typeof import("@/db").getDb | undefined;
let clickRoute: typeof import("@/app/api/blog/click/route");
let actions: typeof import("@/features/blog/products/product-actions");
let products: typeof import("@/features/blog/products/products");
let card: typeof import("@/features/blog/products/product-card");
let getProductsOverview: typeof import("@/features/blog/products/products-overview").getProductsOverview;

const owner = { id: "blog-owner", email: "owner@blog-integration.invalid" };
const coOwner = { id: "blog-co-owner", email: "co-owner@blog-integration.invalid" };
const visitor = { id: "blog-visitor", email: "visitor@blog-integration.invalid" };
const ownerActor = { type: "owner", userId: owner.id } as OwnerActor;

const officialLink = { provider: "公式", url: "https://maker.invalid/tester", affiliate: false };
const adLink = { provider: "Amazon", url: "https://shop.invalid/ad-tester", affiliate: true };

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
  for (const user of [owner, coOwner, visitor]) {
    await sql`insert into "user" (id, name, email, email_verified)
      values (${user.id}, 'Integration User', ${user.email}, true)`;
  }

  vi.stubEnv("DATABASE_URL", target.toString());
  vi.stubEnv("OWNER_EMAILS", `${owner.email},${coOwner.email}`);
  ({ getDb } = await import("@/db"));
  clickRoute = await import("@/app/api/blog/click/route");
  actions = await import("@/features/blog/products/product-actions");
  products = await import("@/features/blog/products/products");
  card = await import("@/features/blog/products/product-card");
  ({ getProductsOverview } = await import("@/features/blog/products/products-overview"));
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

beforeEach(() => {
  sessionState.current = owner;
  cacheState.updatedTags.length = 0;
  vi.stubEnv("BLOG_AFFILIATE_ENABLED", "false");
  vi.stubEnv("VERCEL_ENV", undefined);
});

afterEach(async () => {
  vi.useRealTimers();
  await sql`truncate blog_post, blog_product, blog_asset cascade`;
});

function productInput({ id = "usb-tester", links = [officialLink, adLink] } = {}) {
  return { id, name: "試験用の商品", description: "", assetId: null as string | null, links };
}

async function createProduct(options: { id?: string; links?: BlogProductLink[] } = {}) {
  await expect(actions.createProductAction(productInput(options))).resolves.toEqual({
    ok: true,
    value: null,
  });
}

async function createPost({
  title = "記事",
  publishedProductIds,
  draftProductIds,
  publishedAt = new Date(),
}: {
  title?: string;
  publishedProductIds: string[] | null;
  draftProductIds?: string[];
  publishedAt?: Date;
}) {
  const id = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const hasNewerDraft = draftProductIds !== undefined;
  await sql`insert into blog_post (id, user_id, slug, title, revision)
    values (${id}, ${owner.id}, ${id}, ${title}, ${hasNewerDraft ? 2 : 1})`;
  await sql`insert into blog_revision (id, post_id, number, title, excerpt, body, product_ids, origin)
    values (${revisionId}, ${id}, 1, ${title}, '', '', ${publishedProductIds ?? []}, 'owner')`;
  if (hasNewerDraft) {
    await sql`insert into blog_revision (id, post_id, number, title, excerpt, body, product_ids, origin)
      values (${crypto.randomUUID()}, ${id}, 2, ${title}, '', '', ${draftProductIds}, 'owner')`;
  }
  if (publishedProductIds) {
    // Date は timestamptz として渡る。timezone の無い列へそのまま入れると DB の timezone の時刻になる
    await sql`update blog_post set published_revision_id = ${revisionId},
      published_at = ${publishedAt}::timestamptz at time zone 'UTC',
      published_updated_at = ${publishedAt}::timestamptz at time zone 'UTC' where id = ${id}`;
  }
  return id;
}

function sendClick({
  body,
  site = "same-origin",
}: {
  body: unknown;
  site?: string | null;
}) {
  return clickRoute.POST(
    new Request("http://localhost:3000/api/blog/click", {
      method: "POST",
      headers: site ? { "sec-fetch-site": site } : {},
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

async function listClicks() {
  return [
    ...(await sql`select post_id, product_id, provider, day::text, count
      from blog_product_click order by day, provider`),
  ];
}

describe("クリックの計測", () => {
  it("公開中の版が参照する商品のクリックを、日本時間の日ごとに数える", async () => {
    await createProduct();
    const postId = await createPost({ publishedProductIds: ["usb-tester"] });
    const click = { postId, productId: "usb-tester", provider: "公式" };

    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T14:59:59Z") });
    expect((await sendClick({ body: click })).status).toBe(204);
    vi.setSystemTime(new Date("2026-12-30T15:00:00Z"));
    expect((await sendClick({ body: click })).status).toBe(204);

    const row = { post_id: postId, product_id: "usb-tester", provider: "公式", count: 1 };
    expect(await listClicks()).toEqual([
      { ...row, day: "2026-12-30" },
      { ...row, day: "2026-12-31" },
    ]);
  });

  it("同時のクリックを取りこぼさない", async () => {
    await createProduct();
    const postId = await createPost({ publishedProductIds: ["usb-tester"] });
    await Promise.all(
      Array.from({ length: 40 }, () =>
        sendClick({ body: { postId, productId: "usb-tester", provider: "Amazon" } }),
      ),
    );
    expect(await listClicks()).toMatchObject([{ provider: "Amazon", count: 40 }]);
  });

  it("未公開、取り下げ済み、参照していない商品、知らない提供元、壊れた値を数えない", async () => {
    await createProduct();
    await createProduct({ id: "unused" });
    const published = await createPost({
      publishedProductIds: ["usb-tester"],
      draftProductIds: ["usb-tester", "unused"],
    });
    const unpublished = await createPost({
      publishedProductIds: null,
      draftProductIds: ["usb-tester"],
    });
    const withdrawn = await createPost({ publishedProductIds: ["usb-tester"] });
    await sql`update blog_post set published_revision_id = null where id = ${withdrawn}`;

    const valid = { postId: published, productId: "usb-tester", provider: "公式" };
    const ignored = [
      { ...valid, postId: unpublished },
      { ...valid, postId: withdrawn },
      { ...valid, postId: crypto.randomUUID() },
      { ...valid, productId: "unused" },
      { ...valid, productId: "unknown" },
      { ...valid, provider: "知らない店" },
      { ...valid, provider: "" },
      { ...valid, postId: "'; drop table blog_post; --" },
      { ...valid, padding: "x".repeat(1024) },
      "{",
      "",
    ];
    for (const body of ignored) {
      expect((await sendClick({ body })).status).toBe(204);
    }
    expect(await listClicks()).toEqual([]);

    await sendClick({ body: valid });
    expect(await listClicks()).toHaveLength(1);
  });

  it.each(["cross-site", "same-site", "none", null])(
    "sec-fetch-site が %s の要求を断る",
    async (site) => {
      await createProduct();
      const postId = await createPost({ publishedProductIds: ["usb-tester"] });
      const response = await sendClick({
        body: { postId, productId: "usb-tester", provider: "公式" },
        site,
      });
      expect(response.status).toBe(403);
      expect(await listClicks()).toEqual([]);
    },
  );
});

describe("商品の書き込み", () => {
  it("登録、編集、取り扱いの終了と再開ができ、公開側のキャッシュを無効にする", async () => {
    await createProduct();
    await expect(
      actions.updateProductAction({ ...productInput(), name: "新しい名前", links: [officialLink] }),
    ).resolves.toMatchObject({ ok: true });
    await expect(actions.archiveProductAction("usb-tester")).resolves.toMatchObject({ ok: true });

    const saved = await products.getProducts({ ids: ["usb-tester", "unknown"] });
    expect([...saved.values()]).toEqual([
      {
        id: "usb-tester",
        name: "新しい名前",
        description: "",
        image: null,
        links: [officialLink],
        isArchived: true,
      },
    ]);

    await actions.resumeProductAction("usb-tester");
    expect(await products.listProducts({ userId: owner.id })).toMatchObject([
      { id: "usb-tester", isArchived: false },
    ]);
    expect(cacheState.updatedTags).toEqual(Array(4).fill("blog-public"));
  });

  it("使用中の ID での登録は、元の商品を上書きしない", async () => {
    await createProduct();
    await expect(
      actions.createProductAction({ ...productInput(), name: "別の商品" }),
    ).resolves.toMatchObject({ ok: false, code: "conflict" });
    expect(await products.listProducts({ userId: owner.id })).toMatchObject([
      { name: "試験用の商品" },
    ]);
  });

  it.each([
    ["http の URL", { links: [{ ...officialLink, url: "http://maker.invalid/" }] }],
    ["javascript の URL", { links: [{ ...officialLink, url: "javascript:alert(1)" }] }],
    ["ログイン情報を含む URL", { links: [{ ...officialLink, url: "https://a:b@maker.invalid/" }] }],
    ["空白を除くと重複する提供元", { links: [officialLink, { ...adLink, provider: " 公式 " }] }],
    ["41 文字の提供元", { links: [{ ...officialLink, provider: "店".repeat(41) }] }],
    [
      "11 件のリンク",
      { links: Array.from({ length: 11 }, (_, i) => ({ ...officialLink, provider: `店${i}` })) },
    ],
    ["本文に書けない ID", { id: "USB Tester" }],
    ["登録の無い画像", { assetId: "7d2f6b0e-93c1-4c55-8f0e-0d4c2a5b9e11" }],
  ])("%s を断る", async (_, change) => {
    await expect(
      actions.createProductAction({ ...productInput(), ...change }),
    ).resolves.toMatchObject({ ok: false, code: "invalid" });
    expect(await products.listProducts({ userId: owner.id })).toEqual([]);
  });

  it.each([
    { label: "ログインしていない人", user: null, code: "unauthenticated" },
    { label: "持ち主でない人", user: visitor, code: "forbidden" },
    { label: "別の持ち主", user: coOwner, code: "not-found" },
  ])("$label の編集、取り扱い終了、成果の入力を断る", async ({ user, code }) => {
    await createProduct();
    const before = await sql`select * from blog_product`;
    cacheState.updatedTags.length = 0;
    sessionState.current = user;

    const results = await Promise.all([
      actions.updateProductAction({ ...productInput(), name: "書き換え" }),
      actions.archiveProductAction("usb-tester"),
      actions.resumeProductAction("usb-tester"),
      actions.saveProductOutcomeAction({
        productId: "usb-tester",
        provider: "Amazon",
        month: "2026-01",
        orders: 1,
        revenueYen: 1,
      }),
    ]);

    for (const result of results) expect(result).toMatchObject({ ok: false, code });
    expect([...(await sql`select * from blog_product`)]).toEqual([...before]);
    expect([...(await sql`select * from blog_product_outcome`)]).toEqual([]);
    expect(cacheState.updatedTags).toEqual([]);
  });
});

describe("確定した成果", () => {
  const outcome = {
    productId: "usb-tester",
    provider: "Amazon",
    month: "2026-11",
    orders: 3,
    revenueYen: 450,
  };

  it("同じ月は上書きし、0 件の入力と未入力を区別する", async () => {
    await createProduct();
    expect((await getProductsOverview({ owner: ownerActor })).outcomes).toEqual([]);

    await actions.saveProductOutcomeAction(outcome);
    await actions.saveProductOutcomeAction({ ...outcome, orders: 0, revenueYen: 0 });
    await actions.saveProductOutcomeAction({ ...outcome, month: "2026-10" });

    expect((await getProductsOverview({ owner: ownerActor })).outcomes).toEqual([
      { ...outcome, orders: 0, revenueYen: 0 },
      { ...outcome, month: "2026-10" },
    ]);
  });

  it.each([{ month: "2026-13" }, { month: "2099-01" }, { orders: -1 }, { revenueYen: 1.5 }])(
    "%o を断る",
    async (change) => {
      await createProduct();
      await expect(
        actions.saveProductOutcomeAction({ ...outcome, ...change }),
      ).resolves.toMatchObject({ ok: false, code: "invalid" });
      expect([...(await sql`select * from blog_product_outcome`)]).toEqual([]);
    },
  );
});

describe("商品の一覧", () => {
  it("使っている記事と、直近 30 日と全期間のクリックを商品別と記事別に出す", async () => {
    await createProduct();
    await createProduct({ id: "second" });
    const both = await createPost({
      title: "両方",
      publishedProductIds: ["usb-tester", "second"],
    });
    const drafted = await createPost({
      title: "下書き",
      publishedProductIds: [],
      draftProductIds: ["second"],
    });
    for (const [productId, day, count] of [
      ["usb-tester", "2026-12-30", 5],
      ["usb-tester", "2026-12-01", 3],
      ["usb-tester", "2026-11-30", 7],
      ["second", "2026-12-30", 2],
    ] as const) {
      await sql`insert into blog_product_click (post_id, product_id, provider, day, count)
        values (${both}, ${productId}, '公式', ${day}, ${count})`;
    }

    const overview = await getProductsOverview({
      owner: ownerActor,
      now: new Date("2026-12-30T03:00:00Z"),
    });
    const byId = new Map(overview.products.map((product) => [product.id, product]));
    expect(byId.get("usb-tester")).toMatchObject({
      clicks: { recent: 8, total: 15 },
      usages: [{ postId: both, label: "両方", isPublished: true }],
    });
    expect(byId.get("second")?.clicks).toEqual({ recent: 2, total: 2 });
    expect(byId.get("second")?.usages).toHaveLength(2);
    expect(byId.get("second")?.usages).toContainEqual({
      postId: drafted,
      label: "下書き",
      isPublished: false,
    });
    expect(overview.postClicks).toEqual([{ postId: both, label: "両方", recent: 10, total: 17 }]);
  });

  it("成果の入力欄は、広告の提供元と、外した後の提供元に出す", async () => {
    await createProduct();
    const postId = await createPost({ publishedProductIds: ["usb-tester"] });
    await sendClick({ body: { postId, productId: "usb-tester", provider: "Amazon" } });
    await sendClick({ body: { postId, productId: "usb-tester", provider: "公式" } });
    const listed = async () =>
      (await getProductsOverview({ owner: ownerActor })).products[0].outcomeProviders;

    expect(await listed()).toEqual(["Amazon"]);
    await actions.updateProductAction(productInput({ links: [officialLink] }));
    expect(await listed()).toEqual(["Amazon"]);
  });

  it("見直しの候補は、公開中の記事だけを理由付きで出す", async () => {
    const now = new Date("2026-12-30T03:00:00Z");
    const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
    await createProduct({ id: "ended" });
    await createProduct({ id: "no-links", links: [] });
    await createProduct({ id: "active" });
    await actions.archiveProductAction("ended");
    const ended = await createPost({ publishedProductIds: ["ended"], publishedAt: daysAgo(1) });
    const noLinks = await createPost({
      publishedProductIds: ["no-links"],
      publishedAt: daysAgo(1),
    });
    const old = await createPost({ publishedProductIds: ["active"], publishedAt: daysAgo(181) });
    await createPost({ publishedProductIds: ["active"], publishedAt: daysAgo(180) });
    await createPost({ publishedProductIds: [], publishedAt: daysAgo(400) });
    await createPost({ publishedProductIds: null, draftProductIds: ["ended"] });

    const { reviewCandidates } = await getProductsOverview({ owner: ownerActor, now });
    expect(new Map(reviewCandidates.map(({ postId, reasons }) => [postId, reasons]))).toEqual(
      new Map([
        [ended, ["「試験用の商品」は取り扱いを終えています"]],
        [noLinks, ["「試験用の商品」にリンクがありません"]],
        [old, ["最後の公開から 181 日たっています"]],
      ]),
    );
  });
});

describe("記事の商品の表示", () => {
  async function renderSavedProduct({ postId }: { postId: string | null }) {
    const [product] = await products.listProducts({ userId: owner.id });
    return {
      cardHtml: renderToStaticMarkup(createElement(card.ProductCard, { product, postId })),
      disclosureHtml: renderToStaticMarkup(
        createElement(card.AffiliateDisclosure, { products: [product] }),
      ),
    };
  }

  it.each([
    { setting: "false", vercelEnv: "production" },
    { setting: "", vercelEnv: "production" },
    { setting: "TRUE", vercelEnv: "production" },
    { setting: undefined, vercelEnv: "preview" },
    { setting: undefined, vercelEnv: "development" },
    { setting: undefined, vercelEnv: undefined },
  ])("広告が無効（設定 $setting、環境 $vercelEnv）なら、広告リンクの URL も表記も出さず、プレビューだけで知らせる", async ({
    setting,
    vercelEnv,
  }) => {
    vi.stubEnv("BLOG_AFFILIATE_ENABLED", setting);
    vi.stubEnv("VERCEL_ENV", vercelEnv);
    await createProduct();
    const published = await renderSavedProduct({ postId: crypto.randomUUID() });
    expect(published.cardHtml).toContain(officialLink.url);
    expect(published.cardHtml).not.toContain("shop.invalid");
    expect(published.cardHtml).not.toContain("Amazon");
    expect(published.disclosureHtml).toBe("");

    const preview = await renderSavedProduct({ postId: null });
    expect(preview.cardHtml).not.toContain("shop.invalid");
    expect(preview.cardHtml).toContain("公開ページに出ない広告リンク: Amazon");
  });

  it.each([
    { setting: undefined, vercelEnv: "production" },
    { setting: "true", vercelEnv: "production" },
    { setting: "true", vercelEnv: "preview" },
    { setting: "true", vercelEnv: undefined },
  ])("広告が有効（設定 $setting、環境 $vercelEnv）なら、広告リンクだけに sponsored を付け、冒頭に表記を出す", async ({
    setting,
    vercelEnv,
  }) => {
    vi.stubEnv("BLOG_AFFILIATE_ENABLED", setting);
    vi.stubEnv("VERCEL_ENV", vercelEnv);
    await createProduct();
    const { cardHtml, disclosureHtml } = await renderSavedProduct({ postId: crypto.randomUUID() });
    const relByUrl = new Map(
      [...cardHtml.matchAll(/<a [^>]*>/g)].map(([tag]) => [
        tag.match(/href="([^"]+)"/)?.[1],
        tag.match(/rel="([^"]+)"/)?.[1],
      ]),
    );
    expect(relByUrl).toEqual(
      new Map([
        [officialLink.url, "noopener"],
        [adLink.url, "sponsored nofollow noopener"],
      ]),
    );
    expect(disclosureHtml).toContain("この記事には広告リンクが含まれます");
  });

  it("取り扱いを終えた商品はリンクも広告の表記も出さず、終えたことを示す", async () => {
    vi.stubEnv("BLOG_AFFILIATE_ENABLED", "true");
    await createProduct();
    await actions.archiveProductAction("usb-tester");
    const { cardHtml, disclosureHtml } = await renderSavedProduct({ postId: crypto.randomUUID() });
    expect(cardHtml).not.toContain("<a ");
    expect(cardHtml).not.toContain("https://");
    expect(cardHtml).toContain("取り扱いは終了しました");
    expect(disclosureHtml).toBe("");
  });
});
