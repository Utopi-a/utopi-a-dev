import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildListenKeys } from "@/features/music/track-identity";

const SECRET = "integration-cron-secret";
const NOW = new Date("2026-12-28T19:00:00Z");
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const COVER_URL =
  "https://cdn-images.dzcdn.net/images/cover/0123456789abcdef0123456789abcdef/250x250-000000-80-0-0.jpg";
const RELEASE_MBID = "11111111-1111-4111-8111-111111111111";

const databaseName = `music_retry_${crypto.randomUUID().replaceAll("-", "")}`;
let admin: ReturnType<typeof postgres> | undefined;
let sql: ReturnType<typeof postgres>;
let databaseCreated = false;
let getDb: typeof import("@/db").getDb | undefined;
let getCron: typeof import("@/app/api/cron/music-artwork/route").GET;
let retryArtwork: typeof import("@/features/music/retry-artwork").retryArtwork;
const fetchStub = vi.fn<typeof fetch>();
const searchDeezer = vi.fn<(query: string) => Response>();

function deezerFound(query: string) {
  const song = {
    id: 1,
    title: query.replace(/ Example$/, ""),
    duration: 180,
    artist: { id: 10, name: "Example" },
    album: { title: "Album", cover_medium: COVER_URL },
  };
  return Response.json({ total: 1, data: [song] });
}

function deezerMissed() {
  return Response.json({ total: 0, data: [] });
}

async function respondAsProvider(input: Parameters<typeof fetch>[0]) {
  const { host, pathname, searchParams } = new URL(String(input));
  if (host === "api.deezer.com" && pathname === "/search") {
    return searchDeezer(searchParams.get("q") ?? "");
  }
  if (host === "api.deezer.com") return Response.json({ data: [] });
  if (host === "snapshot.search.nicovideo.jp") return Response.json({ data: [] });
  if (host === "musicbrainz.org") return Response.json({ recordings: [], count: 0 });
  throw new Error(`unexpected request to ${host}`);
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
  const migrations = (await readdir(migrationDirectory))
    .filter((name) => /^\d+_music_.*\.sql$/.test(name))
    .sort();
  for (const migration of migrations) {
    const source = await readFile(path.join(migrationDirectory, migration), "utf8");
    for (const statement of source.split("--> statement-breakpoint")) {
      await sql.unsafe(statement);
    }
  }

  vi.stubEnv("DATABASE_URL", target.toString());
  ({ getDb } = await import("@/db"));
  ({ GET: getCron } = await import("@/app/api/cron/music-artwork/route"));
  ({ retryArtwork } = await import("@/features/music/retry-artwork"));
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
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubEnv("CRON_SECRET", SECRET);
  vi.stubEnv("MUSIC_PUBLIC", "true");
  vi.stubEnv("MUSIC_ARTWORK_LOOKUP", "true");
  vi.stubEnv("MUSIC_YOUTUBE_COVERS", "");
  vi.stubEnv("YOUTUBE_API_KEY", "");
  fetchStub.mockReset().mockImplementation(respondAsProvider);
  vi.stubGlobal("fetch", fetchStub);
  searchDeezer.mockReset().mockImplementation(deezerFound);
  await sql`truncate music_listen, music_artwork, music_track_localization`;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function keyOf(title: string) {
  return buildListenKeys({ title, artist: "Example" }).trackKey;
}

async function addListen({
  title,
  daysAgo = 1,
  durationMs = 180_000,
  releaseMbid = null,
  trackKey = keyOf(title),
}: {
  title: string;
  daysAgo?: number;
  durationMs?: number | null;
  releaseMbid?: string | null;
  trackKey?: string;
}) {
  const at = new Date(NOW.getTime() - daysAgo * DAY);
  await sql`insert into music_listen ${sql({
    listened_at: at,
    created_at: at,
    track_key: trackKey,
    artist_key: buildListenKeys({ title, artist: "Example" }).artistKey,
    title,
    artist: "Example",
    duration_ms: durationMs,
    release_mbid: releaseMbid,
  })}`;
}

async function addArtwork({
  title,
  url = null,
  expiresInMs,
}: {
  title: string;
  url?: string | null;
  expiresInMs: number;
}) {
  await sql`insert into music_artwork ${sql({
    track_key: keyOf(title),
    url,
    expires_at: new Date(NOW.getTime() + expiresInMs),
  })}`;
}

function takeSearches() {
  const queries = searchDeezer.mock.calls.map(([query]) => query.replace(/ Example$/, ""));
  searchDeezer.mockClear();
  return queries;
}

function callCron(authorization?: string) {
  return getCron(
    new Request("http://localhost/api/cron/music-artwork", {
      headers: authorization ? { Authorization: authorization } : {},
    }),
  );
}

it("未検索と期限切れの曲だけを、画像の有無によらず検索する", async () => {
  for (const title of [
    "未検索",
    "期限切れの画像",
    "期限切れの該当なし",
    "有効な画像",
    "有効な該当なし",
  ]) {
    await addListen({ title });
  }
  await addArtwork({ title: "期限切れの画像", url: COVER_URL, expiresInMs: 0 });
  await addArtwork({ title: "期限切れの該当なし", expiresInMs: -HOUR });
  await addArtwork({ title: "有効な画像", url: COVER_URL, expiresInMs: 1 });
  await addArtwork({ title: "有効な該当なし", expiresInMs: 1 });

  expect(await retryArtwork()).toEqual({ found: 3, missed: 0, failed: 0 });
  expect(takeSearches()).toEqual(["未検索", "期限切れの該当なし", "期限切れの画像"]);
  expect(await retryArtwork()).toEqual({ found: 0, missed: 0, failed: 0 });
  expect(takeSearches()).toEqual([]);
});

it("長く待っている順に 3 曲ずつ検索し、見つからない曲が残っても全曲を一巡する", async () => {
  searchDeezer.mockImplementation(deezerMissed);
  await addListen({ title: "曲1", daysAgo: 9 });
  await addListen({ title: "曲2", daysAgo: 1 });
  for (const [title, days] of [
    ["曲3", 8],
    ["曲4", 5],
    ["曲5", 3],
  ] as const) {
    await addListen({ title, daysAgo: 20 });
    await addArtwork({ title, expiresInMs: -days * DAY });
  }

  expect(await retryArtwork()).toEqual({ found: 0, missed: 3, failed: 0 });
  expect(takeSearches()).toEqual(["曲1", "曲3", "曲4"]);
  vi.setSystemTime(NOW.getTime() + DAY);
  await retryArtwork();
  const searched = takeSearches();
  expect(searched.slice(0, 2)).toEqual(["曲5", "曲2"]);
  expect(["曲1", "曲3", "曲4"]).toContain(searched[2]);
});

it("手動指定、リリース ID つき、古い規則のキーの曲が先に待っていても、残りの曲を検索する", async () => {
  const pinned = ["指定1", "指定2", "指定3"];
  vi.stubEnv(
    "MUSIC_YOUTUBE_COVERS",
    JSON.stringify(pinned.map((title) => ({ artist: "Example", title, videoId: "AAAAAAAAAAA" }))),
  );
  for (const title of pinned) await addListen({ title, daysAgo: 30 });
  for (const title of ["盤1", "盤2", "盤3"]) {
    await addListen({ title, daysAgo: 30, releaseMbid: RELEASE_MBID });
  }
  for (const title of ["旧1", "旧2", "旧3"]) {
    await addListen({ title, daysAgo: 30, trackKey: `old-${title}` });
  }
  await addListen({ title: "夜の歌" });

  expect(await retryArtwork()).toEqual({ found: 1, missed: 0, failed: 0 });
  expect(takeSearches()).toEqual(["夜の歌"]);
});

it("リリース ID や再生時間の無い記録が混ざる曲は、再生時間のある記録で照合する", async () => {
  await addListen({ title: "夜の歌", daysAgo: 3, durationMs: 300_000 });
  await addListen({ title: "夜の歌", daysAgo: 2, durationMs: null });
  await addListen({ title: "夜の歌", daysAgo: 1, releaseMbid: RELEASE_MBID });

  // 検索結果は 180 秒の録音なので、300 秒の記録とは一致しない
  expect(await retryArtwork()).toEqual({ found: 0, missed: 1, failed: 0 });
  expect(takeSearches()).toEqual(["夜の歌"]);
});

it.each(["MUSIC_PUBLIC", "MUSIC_ARTWORK_LOOKUP"])("%s が無効なら外部へ送らない", async (name) => {
  vi.stubEnv(name, "false");
  await addListen({ title: "夜の歌" });
  expect(await retryArtwork()).toEqual({ found: 0, missed: 0, failed: 0 });
  expect(fetchStub).not.toHaveBeenCalled();
});

it("同時に実行しても、同じ曲の検索は 1 回だけにする", async () => {
  await addListen({ title: "夜の歌" });
  const results = await Promise.all([retryArtwork(), retryArtwork()]);
  expect(results.map(({ found }) => found).sort()).toEqual([0, 1]);
  expect(takeSearches()).toEqual(["夜の歌"]);
});

it("認証を通った要求だけが検索し、件数だけを保存させずに返す", async () => {
  await addListen({ title: "夜の歌" });
  for (const authorization of [undefined, SECRET, "Bearer wrong", `token ${SECRET}`]) {
    const response = await callCron(authorization);
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
  vi.stubEnv("CRON_SECRET", "");
  expect((await callCron("Bearer ")).status).toBe(503);
  expect(fetchStub).not.toHaveBeenCalled();

  vi.stubEnv("CRON_SECRET", SECRET);
  const response = await callCron(`Bearer ${SECRET}`);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ found: 1, missed: 0, failed: 0 });
});

it("DB の失敗は 503 にし、曲の情報を応答にもログにも出さない", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await addListen({ title: "夜の歌" });
  await sql`alter table music_artwork rename to music_artwork_unavailable`;
  try {
    const response = await callCron(`Bearer ${SECRET}`);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Unavailable" });
    expect(log.mock.calls).toEqual([["[music] failed to retry artwork"]]);
  } finally {
    await sql`alter table music_artwork_unavailable rename to music_artwork`;
  }
});

it("公開を止めても履歴にない期限切れの YouTube URL だけは破棄する", async () => {
  vi.stubEnv("MUSIC_PUBLIC", "false");
  const url = "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg";
  await addArtwork({ title: "expired", url, expiresInMs: -1 });
  await addArtwork({ title: "valid", url, expiresInMs: HOUR });
  await addArtwork({ title: "another", url: COVER_URL, expiresInMs: -1 });
  await retryArtwork();
  const rows = await sql`select track_key, url from music_artwork`;
  expect(Object.fromEntries(rows.map((row) => [row.track_key, row.url]))).toEqual({
    [keyOf("expired")]: null,
    [keyOf("valid")]: url,
    [keyOf("another")]: COVER_URL,
  });
  expect(fetchStub).not.toHaveBeenCalled();
});

it("定期実行は最大12曲で区切り、次の実行で残りを処理する", async () => {
  for (let i = 0; i < 13; i++) await addListen({ title: "曲" + i });
  expect(await (await callCron(`Bearer ${SECRET}`)).json()).toEqual({
    found: 12,
    missed: 0,
    failed: 0,
  });
  expect(new Set(takeSearches()).size).toBe(12);
  expect(await (await callCron(`Bearer ${SECRET}`)).json()).toEqual({
    found: 1,
    missed: 0,
    failed: 0,
  });
});
