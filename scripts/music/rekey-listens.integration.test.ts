import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { text } from "node:stream/consumers";
import { build } from "esbuild";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { buildListenKeys } from "@/features/music/track-identity";

const databaseName = `music_rekey_${crypto.randomUUID().replaceAll("-", "")}`;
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

  directory = await mkdtemp(path.join(tmpdir(), "rekey-listens-"));
  script = path.join(directory, "rekey-listens.cjs");
  await build({
    entryPoints: [path.resolve(import.meta.dirname, "rekey-listens.ts")],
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
  await getSql()`truncate music_listen, music_track_work, music_artwork`;
});

async function run({ args = [], url = databaseUrl }: { args?: string[]; url?: string } = {}) {
  const child = spawn(process.execPath, [script, ...args], {
    env: { ...process.env, DATABASE_URL: url },
  });
  const [code, stdout, stderr] = await Promise.all([
    new Promise<number | null>((resolve) => child.on("close", resolve)),
    text(child.stdout),
    text(child.stderr),
  ]);
  return { code, stdout, stderr };
}

function apply() {
  return run({ args: ["--apply"] });
}

const LISTENED_AT = "2026-12-28T03:00:00.123456Z";
const SONG = { title: "secret-夜の歌 \"'\\", artist: "secret-Singer" };
const KEYS = buildListenKeys(SONG);
const DAY = 24 * 60 * 60 * 1000;

/** キーを省くと、古い規則で保存した行の代わりに、今の規則では作られないキーを入れる。 */
async function addListen({
  listenedAt = LISTENED_AT,
  trackKey = "old-track",
  artistKey = "old-artist",
  title = SONG.title,
}: {
  listenedAt?: string;
  trackKey?: string;
  artistKey?: string;
  title?: string;
} = {}) {
  await getSql()`
    insert into music_listen
      (listened_at, track_key, artist_key, title, artist, album, duration_ms, media_player, release_mbid, created_at)
    values
      (${listenedAt}::text::timestamptz, ${trackKey}, ${artistKey}, ${title}, ${SONG.artist}, 'Album',
        180000, 'Player', '11111111-1111-4111-8111-111111111111', '2026-12-28T04:00:00Z')
  `;
}

async function addArtwork({
  trackKey,
  url,
  days = 10,
}: {
  trackKey: string;
  url: string | null;
  days?: number;
}) {
  const expiresAt = new Date(Date.now() + days * DAY);
  await getSql()`
    insert into music_artwork (track_key, url, expires_at) values (${trackKey}, ${url}, ${expiresAt})
  `;
  return { track_key: trackKey, url, itunes_url: null, expires_at: expiresAt };
}

/** 時刻はマイクロ秒まで比べるため、文字列で読む。 */
async function findListens() {
  return [
    ...(await getSql()`
      select *, listened_at::text as exact_listened_at from music_listen order by listened_at, track_key
    `),
  ];
}

async function findArtworks() {
  return [...(await getSql()`select * from music_artwork order by track_key`)];
}

async function findArtwork(trackKey: string) {
  return (await findArtworks()).find((row) => row.track_key === trackKey);
}

it("既定では件数だけを示し、--apply で両方のキーだけを更新し、繰り返しても変わらない", async () => {
  await addListen();
  await addListen({ listenedAt: "2026-12-28T05:00:00Z" });
  await addListen({ listenedAt: "2026-12-28T06:00:00Z", trackKey: KEYS.trackKey });
  await addListen({ listenedAt: "2026-12-28T07:00:00Z", ...KEYS });
  const artwork = await addArtwork({ trackKey: "old-track", url: "https://example.com/a.jpg" });
  const before = await findListens();

  const dryRun = await run();
  expect(dryRun).toMatchObject({ code: 0, stderr: "" });
  expect(dryRun.stdout).toContain("確認のみ: 再生記録 3 件のキーを更新し、画像 1 件");
  expect(dryRun.stdout).not.toContain("secret");
  expect(await findListens()).toEqual(before);
  expect(await findArtworks()).toEqual([artwork]);

  const applied = await apply();
  expect(applied).toMatchObject({ code: 0, stderr: "" });
  expect(applied.stdout).toContain("再生記録 3 件のキーを更新し、画像 1 件");
  const after = await findListens();
  expect(after).toEqual(
    before.map((row) => ({ ...row, track_key: KEYS.trackKey, artist_key: KEYS.artistKey })),
  );
  const artworks = await findArtworks();
  expect(artworks).toHaveLength(2);
  expect(artworks).toEqual(
    expect.arrayContaining([artwork, { ...artwork, track_key: KEYS.trackKey }]),
  );

  expect((await apply()).stdout).toContain("再生記録 0 件のキーを更新し、画像 0 件");
  expect(await findListens()).toEqual(after);
  expect(await findArtworks()).toEqual(artworks);
});

it.each([
  ["検索中か画像なしの結果", null, 1],
  ["期限切れの画像", "https://example.com/expired.jpg", -1],
])("新しいキーに%sがあれば、期限の最も長い旧キーの画像で置き換える", async (_label, url, days) => {
  await addListen({ trackKey: "old-1" });
  await addListen({ trackKey: "old-2", listenedAt: "2026-12-28T05:00:00Z" });
  await addArtwork({ trackKey: "old-1", url: "https://example.com/short.jpg", days: 5 });
  const longest = await addArtwork({ trackKey: "old-2", url: "https://example.com/long.jpg" });
  await addArtwork({ trackKey: KEYS.trackKey, url, days });

  expect(await apply()).toMatchObject({ code: 0, stderr: "" });
  expect(await findArtwork(KEYS.trackKey)).toEqual({ ...longest, track_key: KEYS.trackKey });
});

it("新しいキーに期限内の画像があれば、旧キーの画像で上書きしない", async () => {
  await addListen();
  await addArtwork({ trackKey: "old-track", url: "https://example.com/old.jpg", days: 20 });
  const known = await addArtwork({ trackKey: KEYS.trackKey, url: "https://example.com/new.jpg" });

  expect((await apply()).stdout).toContain("画像 0 件");
  expect(await findArtwork(KEYS.trackKey)).toEqual(known);
});

it.each([
  ["画像なしの結果", null, 1],
  ["期限切れの画像", "https://example.com/expired.jpg", -1],
])("旧キーの%sは引き継がない", async (_label, url, days) => {
  await addListen();
  const old = await addArtwork({ trackKey: "old-track", url, days });

  expect(await apply()).toMatchObject({ code: 0, stderr: "" });
  expect(await findListens()).toMatchObject([{ track_key: KEYS.trackKey }]);
  expect(await findArtworks()).toEqual([old]);
});

it.each([
  ["録音", "old-track", "other-work"],
  ["原曲", "other-track", "old-track"],
])("変わるキーが%sとして登録済みなら、確認でも更新でも何も書かずに中止する", async (_label, trackKey, workKey) => {
  await addListen();
  await addArtwork({ trackKey: "old-track", url: "https://example.com/a.jpg" });
  await getSql()`
    insert into music_track_work values (${trackKey}, ${workKey}, 'secret-title', 'secret-artist', true)
  `;
  const before = [await findListens(), await findArtworks()];

  for (const result of [await run(), await apply()]) {
    expect(result).toMatchObject({ code: 1, stdout: "" });
    expect(result.stderr).toContain("music_track_work に 1 件");
    expect(result.stderr).not.toContain("secret");
  }
  expect([await findListens(), await findArtworks()]).toEqual(before);
});

it("変わらないキーの原曲の対応は、更新を止めない", async () => {
  await addListen();
  await getSql()`
    insert into music_track_work values (${KEYS.trackKey}, 'other-work', 'Title', 'Artist', true)
  `;
  expect(await apply()).toMatchObject({ code: 0, stderr: "" });
  expect(await findListens()).toMatchObject([{ track_key: KEYS.trackKey }]);
});

it.each([
  ["更新済みの記録", KEYS],
  ["別の旧キーの記録", { trackKey: "old-other", artistKey: "old-artist" }],
])("同じ時刻の%sと重なるなら、ほかの曲も含めて何も書かずに中止する", async (_label, keys) => {
  await addListen();
  await addListen(keys);
  await addListen({ trackKey: "old-morning", title: "朝の歌" });
  const before = await findListens();

  for (const result of [await run(), await apply()]) {
    expect(result).toMatchObject({ code: 1, stdout: "" });
    expect(result.stderr).toContain("1 件");
    expect(result.stderr).not.toContain("secret");
  }
  expect(await findListens()).toEqual(before);
});

it("引数の誤りと接続の失敗で、値や接続先を表示しない", async () => {
  const wrongArgument = await run({ args: ["secret-argument"] });
  expect(wrongArgument.code).toBe(1);
  expect(wrongArgument.stderr).toContain("使い方");

  const refused = await run({
    url: "postgres://secret-user:secret-password@127.0.0.1:1/secret-database",
  });
  expect(refused.code).toBe(1);
  expect(refused.stderr).toContain("ECONNREFUSED");
  expect(wrongArgument.stderr + refused.stderr).not.toMatch(/secret|127\.0/);
});
