import { readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { siteMetadataConfig } from "@/features/portfolio/site-metadata";

const cacheCalls = vi.hoisted(() => ({ revalidateTag: [] as unknown[] }));

vi.mock("next/cache", () => ({
  // テストは Next.js のリクエストの外で動くので、キャッシュは素通しにして無効化の呼び出しだけを記録する
  unstable_cache: <T>(fn: T) => fn,
  revalidateTag: (...args: unknown[]) => {
    cacheCalls.revalidateTag.push(args);
  },
}));

vi.mock("next/server", () => ({ connection: async () => {} }));

const databaseName = `blog_external_${crypto.randomUUID().replaceAll("-", "")}`;
let admin: ReturnType<typeof postgres> | undefined;
let sql: ReturnType<typeof postgres>;
let databaseCreated = false;
let databaseUrl: string;
let getDb: typeof import("@/db").getDb | undefined;
let external: typeof import("@/features/blog/external-posts/external-posts");
let entries: typeof import("@/features/blog/public-view/list-blog-entries");
let feedRoute: typeof import("@/app/blog/feed.xml/route");
let postImage: typeof import("@/app/(public)/(site-chrome)/blog/[slug]/opengraph-image").default;
let sitemap: typeof import("@/app/sitemap").default;
let cron: typeof import("@/app/api/cron/blog-feeds/route");

beforeAll(async () => {
  const source = process.env.E2E_DATABASE_URL;
  if (!source) throw new Error("E2E_DATABASE_URL must point to a local PostgreSQL instance");
  const target = new URL(source);
  if (
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    !["127.0.0.1", "localhost"].includes(target.hostname) ||
    target.search !== ""
  ) {
    throw new Error("Integration tests only allow PostgreSQL on 127.0.0.1 or localhost");
  }
  admin = postgres(source, { max: 1, onnotice: () => {} });
  await admin`create database ${admin(databaseName)}`;
  databaseCreated = true;
  target.pathname = `/${databaseName}`;
  databaseUrl = target.toString();
  sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });

  const migrationDirectory = path.resolve(import.meta.dirname, "../../drizzle");
  const journal = JSON.parse(
    await readFile(path.join(migrationDirectory, "meta/_journal.json"), "utf8"),
  ) as { entries: { tag: string }[] };
  for (const migration of journal.entries) {
    const text = await readFile(path.join(migrationDirectory, `${migration.tag}.sql`), "utf8");
    for (const statement of text.split("--> statement-breakpoint")) {
      if (statement.trim()) await sql.unsafe(statement);
    }
  }

  vi.stubEnv("DATABASE_URL", databaseUrl);
  vi.stubEnv("CRON_SECRET", "cron-secret");
  ({ getDb } = await import("@/db"));
  external = await import("@/features/blog/external-posts/external-posts");
  entries = await import("@/features/blog/public-view/list-blog-entries");
  feedRoute = await import("@/app/blog/feed.xml/route");
  ({ default: postImage } = await import(
    "@/app/(public)/(site-chrome)/blog/[slug]/opengraph-image"
  ));
  ({ default: sitemap } = await import("@/app/sitemap"));
  cron = await import("@/app/api/cron/blog-feeds/route");
});

afterAll(async () => {
  try {
    if (getDb) await getDb().$client.end({ timeout: 5 });
    if (sql) await sql.end({ timeout: 5 });
    if (admin && databaseCreated) await admin`drop database ${admin(databaseName)}`;
  } finally {
    if (admin) await admin.end({ timeout: 5 });
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

type FeedItem = { url: string; title: string; date: string };

const zennUrl = (id: string) => `https://zenn.dev/utopi_a/articles/${id}`;
const noteItem: FeedItem = {
  url: "https://note.com/utopia_biol/n/n1",
  title: "note の記事",
  date: "2026-11-05T11:14:21.000Z",
};
const newest: FeedItem = { url: zennUrl("c"), title: "C", date: "2026-03-01T00:00:00.000Z" };
const middle: FeedItem = { url: zennUrl("b"), title: "B", date: "2026-02-01T00:00:00.000Z" };
const oldest: FeedItem = { url: zennUrl("a"), title: "A", date: "2026-01-01T00:00:00.000Z" };

let feeds: { zenn: FeedItem[] | "error"; note: FeedItem[] | "error" };
let fetchedUrls: string[];

function toXml({ items }: { items: FeedItem[] }) {
  const xml = items.map(
    ({ url, title, date }) =>
      `<item><title>${title}</title><link>${url}</link><pubDate>${new Date(date).toUTCString()}</pubDate></item>`,
  );
  return `<rss version="2.0"><channel><title>feed</title>${xml.join("")}</channel></rss>`;
}

beforeEach(async () => {
  await sql`truncate blog_external_post, blog_external_feed`;
  feeds = { zenn: [newest, middle, oldest], note: [noteItem] };
  fetchedUrls = [];
  cacheCalls.revalidateTag.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (input: URL) => {
    fetchedUrls.push(input.href);
    const items = input.host === "zenn.dev" ? feeds.zenn : feeds.note;
    return items === "error"
      ? new Response("error", { status: 500 })
      : new Response(toXml({ items }));
  });
});

async function listedTitles() {
  return (await external.listExternalPosts()).map(({ title }) => title);
}

describe("外部の記事の更新", () => {
  it("新しい順に保存し、同じ内容の再取得では無効化しない", async () => {
    expect(await external.refreshExternalPosts()).toEqual([
      { source: "zenn", status: "changed" },
      { source: "note", status: "changed" },
    ]);
    expect(await listedTitles()).toEqual(["note の記事", "C", "B", "A"]);
    expect(cacheCalls.revalidateTag).toHaveLength(1);

    expect((await external.refreshExternalPosts()).map(({ status }) => status)).toEqual([
      "unchanged",
      "unchanged",
    ]);
    expect(cacheCalls.revalidateTag).toHaveLength(1);
  });

  it("feed の期間内から消えた記事を隠し、期間より古い記事は残し、再び現れたら戻す", async () => {
    await external.refreshExternalPosts();
    feeds.zenn = [newest, { ...oldest, title: "A（改題）" }];
    await external.refreshExternalPosts();
    expect(await listedTitles()).toEqual(["note の記事", "C", "A（改題）"]);

    feeds.zenn = [newest, middle];
    await external.refreshExternalPosts();
    expect(await listedTitles()).toEqual(["note の記事", "C", "B", "A（改題）"]);
  });

  it("片方の取得に失敗しても、保存済みの記事ともう片方の更新を保つ", async () => {
    await external.refreshExternalPosts();
    feeds = { zenn: "error", note: [{ ...noteItem, title: "改題" }] };
    expect(await external.refreshExternalPosts()).toEqual([
      { source: "zenn", status: "failed" },
      { source: "note", status: "changed" },
    ]);
    feeds.zenn = [];
    expect((await external.refreshExternalPosts())[0].status).toBe("failed");
    expect(await listedTitles()).toEqual(["改題", "C", "B", "A"]);
  });

  it("6 時間以内は取得せず、過ぎたら同時に来ても 1 回だけ取得する", async () => {
    const refreshAtOnce = () =>
      Promise.all(Array.from({ length: 8 }, () => external.refreshStaleExternalPosts()));
    await refreshAtOnce();
    expect(fetchedUrls).toHaveLength(2);
    await refreshAtOnce();
    expect(fetchedUrls).toHaveLength(2);

    await sql`update blog_external_feed set checked_at = checked_at - interval '7 hours'
      where source = 'zenn'`;
    await refreshAtOnce();
    expect(fetchedUrls.slice(2)).toEqual(["https://zenn.dev/utopi_a/feed"]);
  });
});

describe("外部の記事の一覧", () => {
  it("保存前は feed から直接出し、片方が落ちていれば残りを出し、すべて失敗なら空を返す", async () => {
    expect(await listedTitles()).toEqual(["C", "B", "A", "note の記事"]);
    feeds.zenn = "error";
    expect(await listedTitles()).toEqual(["note の記事"]);
    feeds.note = "error";
    expect(await listedTitles()).toEqual([]);
  });

  it("テーブルが無い DB でも feed から出す", async () => {
    await sql`alter table blog_external_post rename to blog_external_post_missing`;
    try {
      expect(await listedTitles()).toHaveLength(4);
    } finally {
      await sql`alter table blog_external_post_missing rename to blog_external_post`;
    }
  });
});

async function publish({
  id,
  title = "",
  body = "本文",
  tags = [],
  date,
}: {
  id: string;
  title?: string;
  body?: string;
  tags?: string[];
  date: string;
}) {
  await sql`insert into blog_post (id, user_id, slug, title, body, kind, tags, published_at)
    values (${id}, 'owner', ${id}, '下書きの題名', '下書きの本文',
      ${title ? "article" : "short"}, ${tags}, ${date.replace("Z", "")})`;
  await sql`insert into blog_revision (id, post_id, number, title, excerpt, body, tags, origin)
    values (${`r-${id}`}, ${id}, 1, ${title}, '', ${body}, ${tags}, 'owner')`;
  await sql`update blog_post set published_revision_id = ${`r-${id}`} where id = ${id}`;
}

async function listEntries(searchParams: Record<string, string>) {
  const result = await entries.listBlogEntries(entries.parseBlogFilter({ searchParams }));
  return { ...result, names: result.entries.map(({ post }) => post.title || "短文") };
}

async function withoutBlogPosts(run: () => Promise<void>) {
  await sql`alter table blog_post rename to blog_post_missing`;
  try {
    await run();
  } finally {
    await sql`alter table blog_post_missing rename to blog_post`;
  }
}

describe("公開側の一覧", () => {
  beforeEach(async () => {
    await sql`truncate "user" cascade`;
    await sql`insert into "user" (id, name, email) values ('owner', 'Owner', 'o@example.invalid')`;
    await external.refreshExternalPosts();
    await publish({
      id: "article",
      title: "充電器の記事",
      tags: ["充電"],
      date: "2026-02-15T00:00:00.000Z",
    });
    await publish({ id: "short", body: "100%の短文", tags: ["メモ"], date: "2026-12-01T00:00:00.000Z" });
  });

  it("自分の記事、短文、外部の記事を新しい順に混ぜる", async () => {
    expect((await listEntries({})).names).toEqual([
      "短文",
      "note の記事",
      "C",
      "充電器の記事",
      "B",
      "A",
    ]);
  });

  it("検索は自分の本文と外部の題名を探し、タグは自分の記事だけを絞る", async () => {
    expect((await listEntries({ q: "%" })).names).toEqual(["短文"]);
    expect((await listEntries({ q: "ＮＯＴＥ" })).names).toEqual(["note の記事"]);
    expect((await listEntries({ q: "下書き" })).names).toEqual([]);
    expect((await listEntries({ tag: "充電" })).names).toEqual(["充電器の記事"]);
    expect((await listEntries({ tag: "充電", q: "短文" })).names).toEqual([]);
  });

  it("20 件ごとに分け、範囲外のページは最後のページにする", async () => {
    for (let index = 0; index < 18; index++) {
      await publish({ id: `old-${index}`, title: `古い${index}`, date: "2020-01-01T00:00:00.000Z" });
    }
    const first = await listEntries({});
    expect(first).toMatchObject({ page: 1, pageCount: 2 });
    expect(first.names).toHaveLength(20);
    expect(await listEntries({ page: "99" })).toMatchObject({ page: 2 });
    expect((await listEntries({ page: "2" })).names).toHaveLength(4);
    expect(await listEntries({ page: "-1" })).toMatchObject({ page: 1 });
  });

  it("自分の記事を読めないときは、失敗を示して外部の記事を出す", async () => {
    await withoutBlogPosts(async () => {
      const result = await listEntries({});
      expect(result.ownPostsFailed).toBe(true);
      expect(result.names).toEqual(["note の記事", "C", "B", "A"]);
    });
    await sql`truncate blog_post cascade`;
    expect(await listEntries({ q: "無い語" })).toMatchObject({ names: [], ownPostsFailed: false });
  });

  it("RSS は公開版だけを出し、DB を読めなければ保存させない 503 を返す", async () => {
    const response = await feedRoute.GET();
    expect(response.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=300");
    const xml = await response.text();
    expect(xml).toContain("充電器の記事");
    expect(xml).not.toContain("下書き");
    expect(xml).not.toContain("zenn.dev");
    await withoutBlogPosts(async () => {
      const failed = await feedRoute.GET();
      expect(failed.status).toBe(503);
      expect(failed.headers.get("cache-control")).toBe("no-store");
    });
  });

  it("題名のフォントを取れなければ、既定の OGP 画像へ移す", async () => {
    vi.stubGlobal("fetch", async () => new Response("error", { status: 503 }));
    const response = await postImage({ params: Promise.resolve({ slug: "article" }) });
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/opengraph-image.jpg");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("sitemap は DB を読めなくても既存のページを返す", async () => {
    const urls = async () => (await sitemap()).map(({ url }) => url);
    expect(await urls()).toContain(`${siteMetadataConfig.siteUrl}/blog/article`);
    await withoutBlogPosts(async () => {
      const remaining = await urls();
      expect(remaining).toContain(`${siteMetadataConfig.siteUrl}/work`);
      expect(remaining).not.toContain(`${siteMetadataConfig.siteUrl}/blog/article`);
    });
  });
});

describe("/api/cron/blog-feeds", () => {
  function callCron({ authorization }: { authorization?: string }) {
    return cron.GET(
      new Request("http://localhost/api/cron/blog-feeds", {
        headers: authorization ? { authorization } : {},
      }),
    );
  }

  it("CRON_SECRET が一致する要求だけが更新する", async () => {
    expect((await callCron({})).status).toBe(401);
    expect((await callCron({ authorization: "Bearer wrong" })).status).toBe(401);
    expect(fetchedUrls).toEqual([]);

    const response = await callCron({ authorization: "Bearer cron-secret" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      feeds: [
        { source: "zenn", status: "changed" },
        { source: "note", status: "changed" },
      ],
    });
  });
});
