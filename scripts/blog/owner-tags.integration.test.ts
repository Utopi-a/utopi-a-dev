import { readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { AgentActor, OwnerActor } from "@/features/blog/model";

const databaseName = `blog_tags_integration_${crypto.randomUUID().replaceAll("-", "")}`;
let admin: ReturnType<typeof postgres> | undefined;
let sql: ReturnType<typeof postgres>;
let databaseCreated = false;
let getDb: typeof import("@/db").getDb | undefined;
let listOwnerTags: typeof import("@/features/blog/posts/list-owner-tags").listOwnerTags;

const owner = { type: "owner", userId: "tags-owner" } as OwnerActor;
const visitor = { type: "owner", userId: "tags-visitor" } as OwnerActor;
const agent = { type: "agent", userId: owner.userId, tokenId: "token" } as AgentActor;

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
  for (const { userId } of [owner, visitor]) {
    await sql`insert into "user" (id, name, email, email_verified)
      values (${userId}, 'Integration User', ${`${userId}@blog-integration.invalid`}, true)`;
  }
  vi.stubEnv("DATABASE_URL", target.toString());
  ({ getDb } = await import("@/db"));
  ({ listOwnerTags } = await import("@/features/blog/posts/list-owner-tags"));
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
  await sql`delete from blog_post`;
});

async function addPost({
  userId = owner.userId,
  tags,
  updatedAt = "2026-01-01T00:00:00Z",
}: {
  userId?: string;
  tags: string[];
  updatedAt?: string;
}) {
  const id = crypto.randomUUID();
  await sql`insert into blog_post (id, user_id, slug, title, tags, updated_at)
    values (${id}, ${userId}, ${id}, '題名', ${tags}, ${updatedAt})`;
}

it("使った回数の多い順、同数なら最近の原稿の順に、重複なく返す", async () => {
  await addPost({ tags: ["写真", "古い"] });
  await addPost({ tags: ["写真"] });
  await addPost({ tags: ["新しい"], updatedAt: "2026-02-01T00:00:00Z" });
  await addPost({ tags: [], updatedAt: "2026-03-01T00:00:00Z" });
  await expect(listOwnerTags({ actor: owner })).resolves.toEqual(["写真", "新しい", "古い"]);
  await expect(listOwnerTags({ actor: agent })).resolves.toEqual(["写真", "新しい", "古い"]);
});

it("ほかの利用者のタグを混ぜず、回数にも数えない", async () => {
  await addPost({ tags: ["自分", "共通"], updatedAt: "2026-02-01T00:00:00Z" });
  await addPost({ tags: ["自分"] });
  await addPost({ userId: visitor.userId, tags: ["共通", "他人"] });
  await addPost({ userId: visitor.userId, tags: ["共通"] });
  await expect(listOwnerTags({ actor: owner })).resolves.toEqual(["自分", "共通"]);
  await expect(listOwnerTags({ actor: visitor })).resolves.toEqual(["共通", "他人"]);
});

it("原稿が無ければ空、51種類あれば50件だけ返す", async () => {
  await expect(listOwnerTags({ actor: owner })).resolves.toEqual([]);
  await addPost({ tags: Array.from({ length: 51 }, (_, index) => `t${index}`) });
  await expect(listOwnerTags({ actor: owner })).resolves.toHaveLength(50);
});
