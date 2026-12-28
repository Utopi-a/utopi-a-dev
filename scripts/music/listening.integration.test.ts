import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const TOKEN = "integration-token";
const databaseName = `music_integration_${crypto.randomUUID().replaceAll("-", "")}`;
let admin: ReturnType<typeof postgres> | undefined;
let sql: ReturnType<typeof postgres>;
let databaseCreated = false;
let getDb: typeof import("@/db").getDb | undefined;
let validateToken: typeof import("@/app/api/music/1/validate-token/route").GET;
let submitListens: typeof import("@/app/api/music/1/submit-listens/route").POST;
let getMusic: typeof import("@/app/api/music/route").GET;

// 日本時間 2026-12-28 12:00
const NOW = new Date("2026-12-28T03:00:00Z");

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

  // 音楽のテーブルは他のテーブルを参照しないので、自分の migration だけで足りる
  const migrationDirectory = path.resolve(import.meta.dirname, "../../drizzle");
  const migrations = (await readdir(migrationDirectory)).filter((name) =>
    name.endsWith("_music_listen.sql"),
  );
  for (const migration of migrations) {
    const source = await readFile(path.join(migrationDirectory, migration), "utf8");
    for (const statement of source.split("--> statement-breakpoint")) {
      await sql.unsafe(statement);
    }
  }

  vi.stubEnv("DATABASE_URL", target.toString());
  ({ getDb } = await import("@/db"));
  ({ GET: validateToken } = await import("@/app/api/music/1/validate-token/route"));
  ({ POST: submitListens } = await import("@/app/api/music/1/submit-listens/route"));
  ({ GET: getMusic } = await import("@/app/api/music/route"));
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
  vi.stubEnv("MUSIC_TOKEN", TOKEN);
  vi.stubEnv("MUSIC_PUBLIC", "true");
  await sql`truncate music_listen, music_now_playing`;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type ListenInput = {
  at?: string;
  title?: unknown;
  artist?: unknown;
  album?: unknown;
  info?: Record<string, unknown> | null;
};

function listen({ at, title = "夜の歌", artist = "Example", album, info }: ListenInput = {}) {
  return {
    ...(at ? { listened_at: Date.parse(at) / 1000 } : {}),
    track_metadata: {
      artist_name: artist,
      track_name: title,
      release_name: album ?? null,
      additional_info: info ?? null,
    },
  };
}

async function submit({
  type,
  payload,
  authorization = `token ${TOKEN}`,
}: {
  type: string;
  payload: unknown;
  authorization?: string | null;
}) {
  const response = await submitListens(
    new Request("http://localhost/api/music/1/submit-listens?return_msid=true", {
      method: "POST",
      headers: authorization ? { Authorization: authorization } : {},
      body: JSON.stringify({ listen_type: type, payload }),
    }),
  );
  return { status: response.status, body: await response.json() };
}

async function readMusic(query = "") {
  const response = await getMusic(new Request(`http://localhost/api/music${query}`));
  return {
    status: response.status,
    cacheControl: response.headers.get("cache-control"),
    body: await response.json(),
  };
}

async function countListens() {
  const [row] = await sql`select count(*)::int as count from music_listen`;
  return row.count;
}

describe("認証", () => {
  it("正しいトークンは scheme の大文字小文字によらず通り、利用者名を返す", async () => {
    for (const scheme of ["token", "Token", "TOKEN"]) {
      const response = await validateToken(
        new Request("http://localhost/", { headers: { Authorization: `${scheme} ${TOKEN}` } }),
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ valid: true, user_name: "utopi-a" });
    }
  });

  it.each([
    null,
    "token wrong",
    `Bearer ${TOKEN}`,
    "token ",
  ])("%s では検証も保存も拒否する", async (authorization) => {
    const response = await validateToken(
      new Request("http://localhost/", {
        headers: authorization ? { Authorization: authorization } : {},
      }),
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ valid: false, user_name: null });

    const result = await submit({
      type: "single",
      payload: [listen({ at: "2026-12-28T02:00:00Z" })],
      authorization,
    });
    expect(result.status).toBe(401);
    expect(await countListens()).toBe(0);
  });

  it.each([
    "",
    "   ",
  ])("サーバーのトークンが %j なら、何を送られても受け付けない", async (value) => {
    vi.stubEnv("MUSIC_TOKEN", value);
    for (const authorization of ["token ", `token ${TOKEN}`, null]) {
      const result = await submit({
        type: "single",
        payload: [listen({ at: "2026-12-28T02:00:00Z" })],
        authorization,
      });
      expect(result.status).toBe(503);
    }
    expect(await countListens()).toBe(0);
  });
});

describe("記録の保存", () => {
  it("Pano Scrobbler の応答として読める形で返し、送られた情報を元の表記で保存する", async () => {
    const result = await submit({
      type: "single",
      payload: [
        listen({
          at: "2026-12-28T02:00:00Z",
          title: "Ｎｉｇｈｔ (Live)",
          album: "Album",
          info: { duration_ms: 180000, media_player: "YouTube Music", submission_client: "Pano" },
        }),
      ],
    });
    expect(result).toEqual({
      status: 200,
      body: { status: "ok", code: 200, error: null, recording_msid: null },
    });
    const rows =
      await sql`select title, artist, album, duration_ms, media_player from music_listen`;
    expect([...rows]).toEqual([
      {
        title: "Ｎｉｇｈｔ (Live)",
        artist: "Example",
        album: "Album",
        duration_ms: 180000,
        media_player: "YouTube Music",
      },
    ]);
  });

  it("同じ時刻の同じ曲は、再送でも表記ゆれでも 1 件にする", async () => {
    const at = "2026-12-28T02:00:00Z";
    await submit({ type: "single", payload: [listen({ at, title: "Night Song" })] });
    await submit({ type: "single", payload: [listen({ at, title: "Night Song" })] });
    const batch = await submit({
      type: "import",
      payload: [
        listen({ at, title: "ＮＩＧＨＴ  song" }),
        listen({ at: "2026-12-28T02:05:00Z", title: "Night Song" }),
        listen({ at: "2026-12-28T02:05:00Z", title: "night song" }),
      ],
    });
    expect(batch.status).toBe(200);
    expect(await countListens()).toBe(2);
  });

  it("まとめて送られた記録に 1 件でも不正があれば、1 件も保存しない", async () => {
    const result = await submit({
      type: "import",
      payload: [
        listen({ at: "2026-12-28T02:00:00Z" }),
        listen({ at: "2026-12-28T02:05:00Z", title: "" }),
      ],
    });
    expect(result.status).toBe(400);
    expect(await countListens()).toBe(0);
  });

  it("上限の 1000 件と、索引の上限を超える長さの名前を保存できる", async () => {
    const base = Date.parse("2026-12-01T00:00:00Z");
    const result = await submit({
      type: "import",
      payload: Array.from({ length: 1000 }, (_, index) =>
        listen({
          at: new Date(base + index * 1000).toISOString(),
          title: index === 0 ? "\ufdfa".repeat(500) : "夜の歌",
        }),
      ),
    });
    expect(result.status).toBe(200);
    expect(await countListens()).toBe(1000);
  });

  const at = "2026-12-28T02:00:00Z";
  it.each([
    ["時刻の無い確定記録", "single", [listen()]],
    ["ミリ秒の時刻", "single", [{ ...listen(), listened_at: NOW.getTime() }]],
    ["2002 年 10 月より前の時刻", "single", [listen({ at: "2002-09-30T00:00:00Z" })]],
    ["先の時刻", "single", [listen({ at: "2026-12-28T04:00:00Z" })]],
    ["2 件ある single", "single", [listen({ at }), listen({ at })]],
    ["空の import", "import", []],
    ["1001 件の import", "import", Array.from({ length: 1001 }, () => listen({ at }))],
    ["501 文字の曲名", "single", [listen({ at, title: "a".repeat(501) })]],
    ["空白だけのアーティスト名", "single", [listen({ at, artist: "  " })]],
    ["文字列でない曲名", "single", [listen({ at, title: { $ne: "" } })]],
    ["NUL を含む曲名", "single", [listen({ at, title: "a\0b" })]],
    ["負の長さ", "single", [listen({ at, info: { duration_ms: -1 } })]],
    ["integer に収まらない長さ", "single", [listen({ at, info: { duration_ms: 2 ** 31 } })]],
    ["時刻のある再生中", "playing_now", [listen({ at })]],
    ["未知の種類", "delete", [listen({ at })]],
  ])("%s は 400 で拒否する", async (_name, type, payload) => {
    expect((await submit({ type, payload })).status).toBe(400);
    expect(await countListens()).toBe(0);
  });

  it("壊れた JSON は 400、1 MiB を超える本文は 413 で拒否する", async () => {
    const post = (body: string) =>
      submitListens(
        new Request("http://localhost/", {
          method: "POST",
          headers: { Authorization: `token ${TOKEN}` },
          body,
        }),
      );
    expect((await post("{")).status).toBe(400);
    expect((await post(" ".repeat(1024 * 1024 + 1))).status).toBe(413);
  });
});

describe("再生中", () => {
  it("確定した記録には数えず、曲の長さが過ぎたら消える", async () => {
    await submit({ type: "playing_now", payload: [listen({ info: { duration_ms: 180_000 } })] });
    expect((await readMusic()).body).toMatchObject({
      nowPlaying: { title: "夜の歌", artist: "Example", expiresInMs: 180_000 },
      recent: [],
      topTracks: [],
    });

    vi.setSystemTime(NOW.getTime() + 180_000);
    expect((await readMusic()).body).toMatchObject({ nowPlaying: null, recent: [] });
  });

  it.each([
    ["長さが無いとき", null, 10 * 60_000],
    ["長さが 0 のとき", 0, 10 * 60_000],
    ["短すぎるとき", 1, 30_000],
    ["長すぎるとき", 2 ** 31 - 1, 2 * 60 * 60_000],
  ])("%s の期限を決まった範囲に収める", async (_name, duration, expected) => {
    await submit({ type: "playing_now", payload: [listen({ info: { duration_ms: duration } })] });
    expect((await readMusic()).body.nowPlaying.expiresInMs).toBe(expected);
  });

  it("次の曲で上書きし、前の曲の情報を残さない", async () => {
    await submit({ type: "playing_now", payload: [listen({ album: "Album" })] });
    await submit({ type: "playing_now", payload: [listen({ title: "朝の歌" })] });
    expect((await readMusic()).body.nowPlaying).toMatchObject({ title: "朝の歌" });
    const rows = await sql`select title, album from music_now_playing`;
    expect([...rows]).toEqual([{ title: "朝の歌", album: null }]);
  });
});

describe("公開 API", () => {
  it.each([
    undefined,
    "",
    "false",
    "1",
    "TRUE",
  ])("MUSIC_PUBLIC が %s なら公開しない", async (value) => {
    await submit({ type: "single", payload: [listen({ at: "2026-12-28T02:00:00Z" })] });
    vi.stubEnv("MUSIC_PUBLIC", value);
    const result = await readMusic();
    expect(result.status).toBe(404);
    expect(JSON.stringify(result.body)).not.toContain("夜の歌");
  });

  it("別のアプリで聴いた同じ曲は合算し、版違いは別に数え、アプリ・アルバム・時刻は出さない", async () => {
    await submit({
      type: "import",
      payload: [
        listen({
          at: "2026-12-28T01:00:00Z",
          title: "Night",
          album: "Secret Album",
          info: { media_player: "Spotify", duration_ms: 1234 },
        }),
        listen({
          at: "2026-12-28T02:00:00Z",
          title: "NIGHT",
          info: { media_player: "YouTube Music" },
        }),
        listen({ at: "2026-12-28T02:30:00Z", title: "Night (Live)" }),
      ],
    });
    await submit({ type: "playing_now", payload: [listen({ info: { media_player: "Spotify" } })] });

    const { body } = await readMusic();
    expect(body.topTracks).toEqual([
      { title: "NIGHT", artist: "Example", count: 2 },
      { title: "Night (Live)", artist: "Example", count: 1 },
    ]);
    expect(body.topArtists).toEqual([{ artist: "Example", count: 3 }]);
    expect(body.recent[0]).toEqual({
      title: "Night (Live)",
      artist: "Example",
      listenedOn: "2026-12-28",
    });
    expect(JSON.stringify(body)).not.toMatch(
      /Spotify|YouTube|1234|player|duration|album|T\d\d:|\d{10}/i,
    );
  });

  it("?view=now は集計を含まず、日付は日本時間で返し、どの応答も保存させない", async () => {
    await submit({ type: "single", payload: [listen({ at: "2026-12-27T15:00:00Z" })] });
    const light = await readMusic("?view=now");
    expect(light.body).toEqual({
      nowPlaying: null,
      recent: [{ title: "夜の歌", artist: "Example", listenedOn: "2026-12-28" }],
    });
    expect(light.cacheControl).toBe("no-store");
    expect((await readMusic()).cacheControl).toBe("no-store");
    expect((await readMusic("?view=all")).status).toBe(400);
  });

  it("期間は日本時間の 0 時で区切り、最近の記録は期間によらず返す", async () => {
    await submit({
      type: "import",
      payload: [
        // 今日を含む 7 日の始まりは 12/22 0:00、30 日の始まりは 11/29 0:00（日本時間）
        listen({ at: "2026-12-21T15:00:00Z", title: "7日の内" }),
        listen({ at: "2026-12-21T14:59:59Z", title: "7日の外" }),
        listen({ at: "2026-11-28T15:00:00Z", title: "30日の内" }),
        listen({ at: "2026-11-28T14:59:59Z", title: "30日の外" }),
      ],
    });
    const titles = async (period: string) =>
      (await readMusic(`?period=${period}`)).body.topTracks.map(
        (track: { title: string }) => track.title,
      );

    expect(await titles("7d")).toEqual(["7日の内"]);
    expect(await titles("30d")).toEqual(["7日の内", "7日の外", "30日の内"]);
    expect(await titles("all")).toHaveLength(4);
    expect((await readMusic("?period=7d")).body.recent).toHaveLength(4);
    expect((await readMusic("?period=1y")).status).toBe(400);
  });

  it("DB を使えないときは 503 を返し、曲名もトークンもログに出さない", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await sql`alter table music_listen rename to music_listen_unavailable`;
    try {
      const saved = await submit({
        type: "single",
        payload: [listen({ at: "2026-12-28T02:00:00Z" })],
      });
      expect(saved.status).toBe(503);
      expect((await readMusic()).status).toBe(503);
    } finally {
      await sql`alter table music_listen_unavailable rename to music_listen`;
    }
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/夜の歌|integration-token/);
  });
});
