import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import postgres from "postgres";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { UploadedAsset } from "@/features/blog/assets/asset-url";

// 認証（better-auth のセッション）と Next.js の実行環境だけを差し替え、DB・画像処理・保存先は本物を使う
type SessionUser = { id: string; email: string };
const sessionState = vi.hoisted(() => ({ current: null as null | SessionUser }));

vi.mock("@/features/auth/get-session/get-session", () => ({
  getSession: async () =>
    sessionState.current && { user: { ...sessionState.current, emailVerified: true } },
}));

vi.mock("next/cache", () => ({
  unstable_cache: <T>(fn: T) => fn,
  updateTag: () => {},
  revalidateTag: () => {},
}));

const databaseName = `blog_assets_integration_${crypto.randomUUID().replaceAll("-", "")}`;
let admin: ReturnType<typeof postgres> | undefined;
let sql: ReturnType<typeof postgres>;
let databaseCreated = false;
let storageDir: string;
let getDb: typeof import("@/db").getDb | undefined;
let assetsRoute: typeof import("@/app/api/blog/assets/route");
let exportRoute: typeof import("@/app/api/blog/export/route");
let mediaRoute: typeof import("@/app/blog/media/[id]/route");
let sizedMediaRoute: typeof import("@/app/blog/media/[id]/[width]/route");
let getImages: typeof import("@/features/blog/assets/assets").getImages;

const owner = { id: "blog-owner", email: "owner@blog-integration.invalid" };
const coOwner = { id: "blog-co-owner", email: "co-owner@blog-integration.invalid" };
const visitor = { id: "blog-visitor", email: "visitor@blog-integration.invalid" };

const s3EnvNames = [
  "GALLERY_STORAGE_ENDPOINT",
  "GALLERY_STORAGE_BUCKET",
  "GALLERY_STORAGE_ACCESS_KEY_ID",
  "GALLERY_STORAGE_SECRET_ACCESS_KEY",
  "GALLERY_STORAGE_PUBLIC_URL",
];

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

  storageDir = await mkdtemp(path.join(tmpdir(), "blog-assets-integration-"));
  vi.stubEnv("DATABASE_URL", target.toString());
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("OWNER_EMAILS", `${owner.email},${coOwner.email}`);
  vi.stubEnv("GALLERY_STORAGE_LOCAL_DIR", storageDir);
  for (const name of s3EnvNames) vi.stubEnv(name, "");
  ({ getDb } = await import("@/db"));
  ({ getImages } = await import("@/features/blog/assets/assets"));
  assetsRoute = await import("@/app/api/blog/assets/route");
  exportRoute = await import("@/app/api/blog/export/route");
  mediaRoute = await import("@/app/blog/media/[id]/route");
  sizedMediaRoute = await import("@/app/blog/media/[id]/[width]/route");
});

afterAll(async () => {
  try {
    if (getDb) await getDb().$client.end({ timeout: 5 });
    if (sql) await sql.end({ timeout: 5 });
    if (admin && databaseCreated) await admin`drop database ${admin(databaseName)}`;
    if (storageDir) await rm(storageDir, { recursive: true, force: true });
  } finally {
    if (admin) await admin.end({ timeout: 5 });
    vi.unstubAllEnvs();
  }
});

let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  sessionState.current = owner;
  errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  errorLog.mockRestore();
  await sql`truncate blog_post, blog_product, blog_asset cascade`;
  await rm(path.join(storageDir, "blog"), { recursive: true, force: true });
});

let jpegCount = 0;

/** 呼ぶたびに中身（hash）の違う JPEG。GPS を含む。 */
async function createJpeg({ width = 800, height = 600 } = {}) {
  jpegCount += 1;
  return sharp({ create: { width, height, channels: 3, background: "#5a8" } })
    .jpeg()
    .withExif({
      IFD0: { ImageDescription: `test ${jpegCount}` },
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "36/1 5/1 0/1",
        GPSLongitudeRef: "E",
        GPSLongitude: "140/1 6/1 0/1",
      },
    })
    .toBuffer();
}

function uploadRequest({
  body,
  name = "photo.jpg",
  site = "same-origin",
}: {
  body: Uint8Array;
  name?: string;
  site?: string;
}) {
  const form = new FormData();
  form.set("file", new File([new Uint8Array(body)], name, { type: "image/jpeg" }));
  return new Request("http://localhost:4307/api/blog/assets", {
    method: "POST",
    headers: { "sec-fetch-site": site },
    body: form,
  });
}

async function upload(options: { body: Uint8Array; name?: string }) {
  const response = await assetsRoute.POST(uploadRequest(options));
  expect(response.status).toBe(201);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return ((await response.json()) as { asset: UploadedAsset }).asset;
}

function getMedia({ id, width, as }: { id: string; width?: number | string; as?: SessionUser }) {
  sessionState.current = as ?? null;
  const request = new Request(`http://localhost:4307/blog/media/${id}`);
  return width === undefined
    ? mediaRoute.GET(request, { params: Promise.resolve({ id }) })
    : sizedMediaRoute.GET(request, { params: Promise.resolve({ id, width: String(width) }) });
}

async function expectHidden(response: Response) {
  expect(response.status).toBe(404);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.text()).toBe("");
}

async function listObjects() {
  const entries = await readdir(storageDir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(storageDir, path.join(entry.parentPath, entry.name)))
    .sort();
}

async function assetCount() {
  const [{ count }] = await sql<
    { count: number }[]
  >`select count(*)::int as count from blog_asset`;
  return count;
}

async function createPost({ title = "題名", body = "本文" } = {}) {
  const id = crypto.randomUUID();
  await sql`insert into blog_post (id, user_id, slug, title, excerpt, body, tags)
    values (${id}, ${owner.id}, ${id}, ${title}, '概要', ${body}, ${["日記"]})`;
  return id;
}

async function addRevision({
  postId,
  number,
  body = "本文",
  assetIds = [],
  productIds = [],
}: {
  postId: string;
  number: number;
  body?: string;
  assetIds?: string[];
  productIds?: string[];
}) {
  const id = crypto.randomUUID();
  await sql`insert into blog_revision
    (id, post_id, number, title, excerpt, body, tags, asset_ids, product_ids, origin)
    values (${id}, ${postId}, ${number}, '公開した題名', '', ${body}, ${["日記"]},
      ${assetIds}, ${productIds}, 'owner')`;
  await sql`update blog_post set revision = ${number} where id = ${postId}`;
  return id;
}

async function setPublished({ postId, revisionId }: { postId: string; revisionId: string | null }) {
  await sql`update blog_post
    set published_revision_id = ${revisionId}, published_at = coalesce(published_at, now())
    where id = ${postId}`;
}

describe("画像の保存", () => {
  it("暗号化して置き、復号した画像に位置情報を残さない", async () => {
    const asset = await upload({ body: await createJpeg({ width: 3000, height: 2000 }) });
    expect(asset).toEqual({
      id: expect.any(String),
      width: 2560,
      height: 1707,
      widths: [640, 1280, 2560],
      url: `/blog/media/${asset.id}`,
      fileName: "photo.jpg",
    });
    expect(await getImages({ ids: [asset.id, crypto.randomUUID()] })).toEqual(
      new Map([[asset.id, { id: asset.id, width: 2560, height: 1707, widths: [640, 1280, 2560] }]]),
    );

    const objects = await listObjects();
    expect(objects).toEqual([1280, 2560, 640].map((width) => `blog/${asset.id}/${width}.bin`));
    for (const object of objects) {
      const stored = await readFile(path.join(storageDir, object));
      expect(stored.includes("RIFF")).toBe(false);
      expect(stored.includes("WEBP")).toBe(false);
      await expect(sharp(stored).metadata()).rejects.toThrow();
    }

    const response = await getMedia({ id: asset.id, width: 1280, as: owner });
    const metadata = await sharp(await response.arrayBuffer()).metadata();
    expect(metadata).toMatchObject({ format: "webp", width: 1280 });
    expect(metadata.exif).toBeUndefined();
    const largest = await getMedia({ id: asset.id, as: owner });
    expect((await sharp(await largest.arrayBuffer()).metadata()).width).toBe(2560);
  });

  it("同じ画像の再送には前の結果を返し、別の持ち主とは共有しない", async () => {
    const body = await createJpeg();
    const first = await upload({ body });
    expect(await upload({ body, name: "again.jpg" })).toEqual(first);
    expect(await listObjects()).toHaveLength(2);

    sessionState.current = coOwner;
    expect((await upload({ body })).id).not.toBe(first.id);
    expect(await assetCount()).toBe(2);
  });

  it("同時に再送しても、行も object も 1 件分しか残らない", async () => {
    const body = await createJpeg();
    const assets = await Promise.all(Array.from({ length: 6 }, () => upload({ body })));

    expect(new Set(assets.map(({ id }) => id)).size).toBe(1);
    expect(await assetCount()).toBe(1);
    expect(await listObjects()).toEqual([
      `blog/${assets[0].id}/640.bin`,
      `blog/${assets[0].id}/800.bin`,
    ]);
    expect((await getMedia({ id: assets[0].id, as: owner })).status).toBe(200);
  });

  it("行を作れなければ置いた object を消し、鍵をログに出さない", async () => {
    await sql.unsafe(`create function refuse_asset() returns trigger language plpgsql as
      $$ begin raise exception 'refused'; end $$;
      create trigger refuse_asset before insert on blog_asset
      for each row execute function refuse_asset();`);
    try {
      const response = await assetsRoute.POST(uploadRequest({ body: await createJpeg() }));
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ code: "unavailable" });
    } finally {
      await sql.unsafe("drop trigger refuse_asset on blog_asset; drop function refuse_asset();");
    }
    expect(await listObjects()).toEqual([]);
    expect(errorLog.mock.calls).toEqual([["画像の記録に失敗しました", "DB error P0001"]]);
  });

  it("R2 への書き込みが途中で失敗したら、置けた分も消す", async () => {
    const bucket = new Map<string, Uint8Array>();
    let refusedWidth: string | null = "1280.bin";
    for (const name of s3EnvNames) vi.stubEnv(name, "https://storage.invalid");
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (init.method === "PUT") {
        if (refusedWidth && url.endsWith(refusedWidth)) return new Response(null, { status: 500 });
        // 失敗した書き込みより後に終わる書き込みも片付くことを確かめる
        await new Promise((resolve) => setTimeout(resolve, 20));
        bucket.set(url, init.body as Uint8Array);
        return new Response(null);
      }
      if (init.method === "DELETE") {
        bucket.delete(url);
        return new Response(null, { status: 204 });
      }
      const stored = bucket.get(url);
      return stored ? new Response(new Uint8Array(stored)) : new Response(null, { status: 404 });
    });
    try {
      const body = await createJpeg({ width: 3000, height: 2000 });
      const response = await assetsRoute.POST(uploadRequest({ body }));
      expect(response.status).toBe(503);
      expect(bucket.size).toBe(0);
      expect(await assetCount()).toBe(0);

      refusedWidth = null;
      const asset = await upload({ body });
      expect(bucket.size).toBe(3);
      expect((await getMedia({ id: asset.id, as: owner })).status).toBe(200);
    } finally {
      vi.unstubAllGlobals();
      for (const name of s3EnvNames) vi.stubEnv(name, "");
    }
  });

  it.each([
    {
      label: "SVG",
      createBody: async () =>
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'),
    },
    {
      label: "GIF",
      createBody: () =>
        sharp({ create: { width: 9, height: 9, channels: 3, background: "#123" } })
          .gif()
          .toBuffer(),
    },
    { label: "4.5MB を超えるファイル", createBody: async () => Buffer.alloc(4_500_001) },
  ])("$label を断る", async ({ createBody }) => {
    const response = await assetsRoute.POST(uploadRequest({ body: await createBody() }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid" });
    expect(await assetCount()).toBe(0);
    expect(await listObjects()).toEqual([]);
  });

  it("持ち主の、このサイトのページからの送信だけを受け付ける", async () => {
    const body = await createJpeg();
    for (const site of ["cross-site", "same-site", "none"]) {
      expect((await assetsRoute.POST(uploadRequest({ body, site }))).status).toBe(403);
    }
    for (const { user, status } of [
      { user: null, status: 401 },
      { user: visitor, status: 403 },
    ]) {
      sessionState.current = user;
      expect((await assetsRoute.POST(uploadRequest({ body }))).status).toBe(status);
      expect((await assetsRoute.GET()).status).toBe(status);
    }
    expect(await assetCount()).toBe(0);
  });

  it("自分の最近の画像を新しい順に返し、鍵と保存先を含めない", async () => {
    const older = await upload({ body: await createJpeg() });
    const newer = await upload({ body: await createJpeg() });
    sessionState.current = coOwner;
    await upload({ body: await createJpeg() });

    sessionState.current = owner;
    const response = await assetsRoute.GET();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ assets: [newer, older] });
  });
});

describe("画像の配信", () => {
  it("未公開の画像は持ち主だけに見え、共有キャッシュに入らない", async () => {
    const { id } = await upload({ body: await createJpeg() });
    const postId = await createPost();
    await addRevision({ postId, number: 1, assetIds: [id] });

    for (const as of [undefined, visitor, coOwner]) {
      await expectHidden(await getMedia({ id, as }));
      await expectHidden(await getMedia({ id, width: 640, as }));
    }
    const response = await getMedia({ id, as: owner });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("公開中だけ誰でも見え、取り下げると見えなくなる", async () => {
    const { id } = await upload({ body: await createJpeg() });
    const draftOnly = await upload({ body: await createJpeg() });
    const postId = await createPost();
    const published = await addRevision({ postId, number: 1, assetIds: [id] });
    await setPublished({ postId, revisionId: published });
    await addRevision({ postId, number: 2, assetIds: [id, draftOnly.id] });

    for (const as of [undefined, visitor, owner]) {
      const response = await getMedia({ id, width: 640, as });
      expect(response.status).toBe(200);
      expect(Object.fromEntries(response.headers)).toEqual({
        "cache-control": "public, max-age=60, s-maxage=300",
        "content-disposition": "inline",
        "content-type": "image/webp",
        "x-content-type-options": "nosniff",
      });
      expect((await sharp(await response.arrayBuffer()).metadata()).width).toBe(640);
    }
    await expectHidden(await getMedia({ id: draftOnly.id }));

    await setPublished({ postId, revisionId: null });
    await expectHidden(await getMedia({ id }));
    expect((await getMedia({ id, as: owner })).headers.get("Cache-Control")).toBe(
      "private, no-store",
    );
  });

  it("商品の画像は、公開中の版がその商品を参照するときだけ見える", async () => {
    const { id } = await upload({ body: await createJpeg() });
    await sql`insert into blog_product (id, user_id, name, asset_id, links)
      values ('desk-lamp', ${owner.id}, 'ランプ', ${id}, '[]')`;
    const postId = await createPost();
    const withoutProduct = await addRevision({ postId, number: 1 });
    const withProduct = await addRevision({ postId, number: 2, productIds: ["desk-lamp"] });

    await setPublished({ postId, revisionId: withoutProduct });
    await expectHidden(await getMedia({ id }));
    await setPublished({ postId, revisionId: withProduct });
    expect((await getMedia({ id })).status).toBe(200);
    await setPublished({ postId, revisionId: null });
    await expectHidden(await getMedia({ id }));
  });

  it("無い画像・無い幅・ID でない値は 404", async () => {
    const { id } = await upload({ body: await createJpeg() });
    await expectHidden(await getMedia({ id: crypto.randomUUID(), as: owner }));
    await expectHidden(await getMedia({ id: "\0", as: owner }));
    for (const width of [641, "0640", "640.0", "../640"]) {
      await expectHidden(await getMedia({ id, width, as: owner }));
    }
  });

  it("鍵や object を差し替えたら配信しない", async () => {
    const asset = await upload({ body: await createJpeg() });
    const other = await upload({ body: await createJpeg() });
    const objectPath = path.join(storageDir, "blog", asset.id, "800.bin");
    const original = await readFile(objectPath);
    async function expectUnavailable() {
      const response = await getMedia({ id: asset.id, as: owner });
      expect(response.status).toBe(503);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.text()).toBe("");
    }

    // 同じ鍵で暗号化した別の幅との差し替えも、object の key が違うので検出する
    await writeFile(objectPath, await readFile(path.join(path.dirname(objectPath), "640.bin")));
    await expectUnavailable();
    const flipped = Buffer.from(original);
    flipped[100] ^= 1;
    await writeFile(objectPath, flipped);
    await expectUnavailable();
    await writeFile(objectPath, original.subarray(0, 10));
    await expectUnavailable();
    await rm(objectPath);
    await expectUnavailable();

    await writeFile(objectPath, original);
    expect((await getMedia({ id: asset.id, as: owner })).status).toBe(200);
    await sql`update blog_asset set encryption_key =
      (select encryption_key from blog_asset where id = ${other.id}) where id = ${asset.id}`;
    await expectUnavailable();
  });
});

describe("書き出し", () => {
  function getExport({ postId }: { postId?: string } = {}) {
    const query = postId === undefined ? "" : `?post=${encodeURIComponent(postId)}`;
    return exportRoute.GET(new Request(`http://localhost:4307/api/blog/export${query}`));
  }

  it("1 件の下書きを front matter 付きの Markdown で返す", async () => {
    const postId = await createPost({ title: "散歩/記録", body: "# 朝\n" });
    const response = await getExport({ postId });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe(
      `attachment; filename="${postId}.md"; filename*=UTF-8''${encodeURIComponent("散歩-記録.md")}`,
    );
    expect(await response.text()).toBe(
      `---\nid: "${postId}"\nrevision: 1\nkind: "article"\ntitle: "散歩/記録"\nexcerpt: "概要"\ntags: ["日記"]\n---\n\n# 朝\n`,
    );
  });

  it("全体は下書きと公開中の版を分けて返し、鍵・メール・持ち主の ID を含めない", async () => {
    const asset = await upload({ body: await createJpeg() });
    await sql`insert into blog_product (id, user_id, name, asset_id, links)
      values ('desk-lamp', ${owner.id}, 'ランプ', ${asset.id}, '[]')`;
    const publishedPost = await createPost({ body: "直している本文" });
    const revisionId = await addRevision({
      postId: publishedPost,
      number: 1,
      body: "公開した本文",
    });
    await setPublished({ postId: publishedPost, revisionId });
    await addRevision({ postId: publishedPost, number: 2 });
    const draftPost = await createPost();

    const response = await getExport();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename="utopi-a-blog-\d{4}-\d{2}-\d{2}\.json"/,
    );
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({
      posts: [
        {
          id: publishedPost,
          publishedAt: expect.any(String),
          draft: { revision: 2, title: "題名", body: "直している本文", tags: ["日記"] },
          published: { revision: 1, title: "公開した題名", body: "公開した本文" },
        },
        { id: draftPost, publishedAt: null, draft: { revision: 1 }, published: null },
      ],
      products: [{ id: "desk-lamp", assetId: asset.id }],
      assets: [{ id: asset.id, fileName: "photo.jpg", width: 800, height: 600 }],
    });
    const [{ encryption_key: encryptionKey }] = await sql`select encryption_key from blog_asset`;
    for (const secret of [encryptionKey, owner.email, owner.id]) {
      expect(text).not.toContain(secret);
    }
  });

  it("持ち主以外と、無い記事には中身を返さない", async () => {
    const postId = await createPost({ body: "秘密の下書き" });
    for (const { user, status } of [
      { user: null, status: 401 },
      { user: visitor, status: 403 },
    ]) {
      sessionState.current = user;
      for (const options of [{}, { postId }]) {
        const response = await getExport(options);
        expect(response.status).toBe(status);
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(await response.text()).not.toContain("秘密");
      }
    }
    sessionState.current = coOwner;
    expect((await getExport({ postId })).status).toBe(404);
    sessionState.current = owner;
    for (const missing of [crypto.randomUUID(), "", "\0"]) {
      expect((await getExport({ postId: missing })).status).toBe(404);
    }
  });
});
