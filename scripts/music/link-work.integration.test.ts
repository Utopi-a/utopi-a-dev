import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";
import { build } from "esbuild";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const databaseName = `music_link_work_${crypto.randomUUID().replaceAll("-", "")}`;
let admin: ReturnType<typeof postgres> | undefined;
let sql: ReturnType<typeof postgres> | undefined;
let databaseCreated = false;
let databaseUrl: string;
let directory: string | undefined;
let script: string;

function getSql() {
  if (!sql) throw new Error("Database is not ready");
  return sql;
}

beforeAll(async () => {
  const target = new URL(process.env.E2E_DATABASE_URL ?? "");
  if (!["127.0.0.1", "localhost"].includes(target.hostname) || target.search !== "") {
    throw new Error("E2E_DATABASE_URL must point to a local PostgreSQL instance");
  }
  admin = postgres(target.toString(), { max: 1, onnotice: () => {} });
  await admin`create database ${admin(databaseName)}`;
  databaseCreated = true;
  target.pathname = `/${databaseName}`;
  databaseUrl = target.toString();
  sql = postgres(databaseUrl, { max: 1, onnotice: () => {} });

  const migrations = path.resolve(import.meta.dirname, "../../drizzle");
  for (const name of (await readdir(migrations)).sort()) {
    if (!/^\d+_music_.*\.sql$/.test(name)) continue;
    const source = await readFile(path.join(migrations, name), "utf8");
    for (const statement of source.split("--> statement-breakpoint")) await sql.unsafe(statement);
  }

  directory = await mkdtemp(path.join(tmpdir(), "link-work-"));
  script = path.join(directory, "link-work.cjs");
  await build({
    entryPoints: [path.resolve(import.meta.dirname, "link-work.ts")],
    outfile: script,
    bundle: true,
    platform: "node",
    format: "cjs",
  });
});

afterAll(async () => {
  await sql?.end({ timeout: 5 });
  if (admin && databaseCreated) await admin`drop database ${admin(databaseName)}`;
  await admin?.end({ timeout: 5 });
  if (directory) await rm(directory, { recursive: true });
});

beforeEach(async () => {
  await getSql()`truncate music_track_work`;
});

async function run({
  input,
  args = [],
  url = databaseUrl,
}: {
  input: unknown;
  args?: string[];
  url?: string;
}) {
  const child = spawn(process.execPath, [script, ...args], {
    env: { ...process.env, DATABASE_URL: url },
  });
  child.stdin.end(typeof input === "string" ? input : JSON.stringify(input));
  const [code, stdout, stderr] = await Promise.all([
    new Promise<number | null>((resolve) => child.on("close", resolve)),
    text(child.stdout),
    text(child.stderr),
  ]);
  return { code, stdout, stderr };
}

function apply(input: unknown) {
  return run({ input, args: ["--apply"] });
}

function findRows() {
  return getSql()`
    select track_key, work_key, original_title, original_artist, is_cover
    from music_track_work order by original_title, track_key
  `;
}

function entry(overrides: Record<string, unknown> = {}) {
  return {
    title: "夜の歌 (cover)",
    artist: "Singer",
    originalTitle: "夜の歌",
    originalArtist: "Composer",
    isCover: true,
    ...overrides,
  };
}

it("既定では書き込まず、--apply で登録し、繰り返しても変わらない", async () => {
  const dryRun = await run({ input: [entry()] });
  expect(dryRun).toMatchObject({ code: 0, stderr: "" });
  expect(dryRun.stdout).toContain("確認のみ: 1 件");
  expect(await findRows()).toHaveLength(0);

  expect(await apply([entry()])).toMatchObject({ code: 0, stderr: "" });
  const rows = await findRows();
  expect(rows).toEqual([
    {
      track_key: expect.stringMatching(/^[0-9a-f]{64}$/),
      work_key: expect.stringMatching(/^[0-9a-f]{64}$/),
      original_title: "夜の歌",
      original_artist: "Composer",
      is_cover: true,
    },
  ]);

  const repeated = await apply([entry(), entry()]);
  expect(repeated).toMatchObject({ code: 0, stderr: "" });
  expect(repeated.stdout).toContain("0 件を登録しました（登録済み・重複 2 件）");
  expect(await findRows()).toEqual(rows);
});

it("カバーと原曲の別表記を同じ原曲に結び付ける", async () => {
  const alias = entry({ title: "Night Song", artist: "Composer", isCover: false });
  const cover = entry({ originalTitle: "[MV] 夜の歌 / Composer" });
  expect(await apply([alias, cover])).toMatchObject({ code: 0 });

  const rows = await findRows();
  expect(rows.map((row) => row.is_cover).sort()).toEqual([false, true]);
  expect(new Set(rows.map((row) => row.work_key)).size).toBe(1);
  expect(new Set(rows.map((row) => row.original_title))).toEqual(new Set(["夜の歌"]));
});

it.each([
  ["別の原曲", { originalTitle: "朝の歌" }],
  ["カバーかどうか", { isCover: false }],
  ["原曲名の表記", { originalArtist: "COMPOSER" }],
])("登録済みと%sが違えば、ほかの項目も含めて何も書かない", async (_label, overrides) => {
  await apply([entry()]);
  const before = await findRows();

  const result = await apply([entry({ title: "別の曲" }), entry(overrides)]);
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("2 件目");
  expect(result.stderr).toContain(before[0].track_key);
  expect(await findRows()).toEqual(before);
});

const chained = entry({
  title: "夜の歌",
  artist: "Composer",
  originalTitle: "古い歌",
  originalArtist: "Ancestor",
});

it("登録済みの行とつながる連鎖を、どちら向きでも拒否する", async () => {
  await apply([entry()]);
  expect((await apply([chained])).code).toBe(1);
  expect(await findRows()).toHaveLength(1);

  await getSql()`truncate music_track_work`;
  await apply([chained]);
  expect((await apply([entry()])).code).toBe(1);
  expect(await findRows()).toHaveLength(1);
});

it.each([
  ["JSON でない", "secret-input"],
  ["空の入力", ""],
  ["空の配列", []],
  ["配列でない", entry()],
  ["空白だけの曲名", [entry({ title: "  " })]],
  ["真偽値でない isCover", [entry({ isCover: "true" })]],
  ["未知の項目", [entry({ "secret-input": 1 })]],
  ["NUL を含む曲名", [entry({ title: "a\0b" })]],
  ["入力内の矛盾", [entry(), entry({ originalTitle: "朝の歌" })]],
  ["自分自身", [entry({ title: "［MV］夜の歌", artist: "composer" })]],
  ["入力内の連鎖", [entry(), chained]],
])("%sを拒否する", async (_label, input) => {
  const result = await apply(input);
  expect(result.code).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr).not.toBe("");
  expect(result.stderr).not.toContain("secret-input");
  expect(await findRows()).toHaveLength(0);
});

it("引数の誤りと接続の失敗で、値や接続先を表示しない", async () => {
  const wrongArgument = await run({ input: [entry()], args: ["secret-argument"] });
  expect(wrongArgument.code).toBe(1);
  expect(wrongArgument.stderr).toContain("使い方");

  const refused = await run({
    input: [entry()],
    url: "postgres://secret-user:secret-password@127.0.0.1:1/secret-database",
  });
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain("ECONNREFUSED");
  const invalidUrl = await run({ input: [entry()], url: "postgres://secret-user:se cret@[/x" });
  expect(invalidUrl.code).toBe(1);
  expect(wrongArgument.stderr + refused.stderr + invalidUrl.stderr).not.toMatch(/secret|127\.0/);
});
