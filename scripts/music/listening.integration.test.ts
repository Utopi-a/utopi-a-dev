import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildListenKeys } from "@/features/music/track-identity";

const TOKEN = "integration-token";
const databaseName = `music_integration_${crypto.randomUUID().replaceAll("-", "")}`;
let admin: ReturnType<typeof postgres> | undefined;
let sql: ReturnType<typeof postgres>;
let databaseCreated = false;
let getDb: typeof import("@/db").getDb | undefined;
let validateToken: typeof import("@/app/api/music/1/validate-token/route").GET;
let submitListens: typeof import("@/app/api/music/1/submit-listens/route").POST;
let stopPlaying: typeof import("@/app/api/music/1/stop/route").POST;
let submitPlayback: typeof import("@/app/api/music/1/playback/route").POST;
let getMusic: typeof import("@/app/api/music/route").GET;
let getArtwork: typeof import("@/app/api/music/artwork/[id]/route").GET;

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
  ({ GET: validateToken } = await import("@/app/api/music/1/validate-token/route"));
  ({ POST: submitListens } = await import("@/app/api/music/1/submit-listens/route"));
  ({ POST: stopPlaying } = await import("@/app/api/music/1/stop/route"));
  ({ POST: submitPlayback } = await import("@/app/api/music/1/playback/route"));
  ({ GET: getMusic } = await import("@/app/api/music/route"));
  ({ GET: getArtwork } = await import("@/app/api/music/artwork/[id]/route"));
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
  // ここでは Next.js のリクエスト外から呼ぶ。after を伴う外部検索は artwork-cache.integration.test.ts で検証する
  vi.stubEnv("MUSIC_ARTWORK_LOOKUP", "false");
  vi.stubEnv("MUSIC_YOUTUBE_COVERS", "");
  await sql`truncate music_listen, music_now_playing, music_track_work, music_track_localization, music_artwork`;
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

async function stop({
  authorization = `token ${TOKEN}`,
  query = "",
}: {
  authorization?: string | null;
  query?: string;
} = {}) {
  const response = await stopPlaying(
    new Request(`http://localhost/api/music/1/stop${query}`, {
      method: "POST",
      headers: authorization ? { Authorization: authorization } : {},
    }),
  );
  return {
    status: response.status,
    cacheControl: response.headers.get("cache-control"),
    body: await response.json(),
  };
}

const PLAYBACK = {
  title: "夜の歌",
  artist: "Example",
  durationMs: 180_000,
  positionMs: 10_000,
  speed: 1,
};

async function sendPlayback({
  body = JSON.stringify(PLAYBACK),
  authorization = `token ${TOKEN}`,
}: {
  body?: string;
  authorization?: string | null;
} = {}) {
  const response = await submitPlayback(
    new Request("http://localhost/api/music/1/playback", {
      method: "POST",
      headers: authorization ? { Authorization: authorization } : {},
      body,
    }),
  );
  return {
    status: response.status,
    cacheControl: response.headers.get("cache-control"),
    artwork: response.headers.get("x-music-artwork"),
    body: await response.json(),
  };
}

async function readMusic(query = "", cookie = "") {
  const response = await getMusic(
    new Request(`http://localhost/api/music${query}`, { headers: { cookie } }),
  );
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

describe("端末からの再生状態", () => {
  const SAVED = {
    status: 200,
    cacheControl: "no-store",
    artwork: null,
    body: { status: "ok", code: 200, error: null },
  };
  const play = (input: Partial<Record<keyof typeof PLAYBACK, unknown>> = {}) =>
    sendPlayback({ body: JSON.stringify({ ...PLAYBACK, ...input }) });
  const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);
  const readNowPlaying = async () => (await readMusic("?view=now")).body.nowPlaying;

  it("位置を応答の時点まで進めて返し、75 秒で消え、履歴には残さない", async () => {
    expect(await play({ speed: 1.25 })).toEqual(SAVED);
    expect(await readNowPlaying()).toEqual({
      title: "夜の歌",
      artist: "Example",
      expiresInMs: 75_000,
      playback: { positionMs: 10_000, durationMs: 180_000, speed: 1.25 },
    });

    advance(20_000);
    expect(await readNowPlaying()).toMatchObject({
      expiresInMs: 55_000,
      playback: { positionMs: 35_000, speed: 1.25 },
    });
    advance(54_999);
    expect(await readNowPlaying()).toMatchObject({ expiresInMs: 1 });
    advance(1);
    expect(await readNowPlaying()).toBeNull();
    expect(await countListens()).toBe(0);
  });

  it("次の送信で位置と期限を更新し、曲の長さより先へは進めない", async () => {
    await play();
    advance(30_000);
    await play({ positionMs: 175_000 });
    expect(await readNowPlaying()).toMatchObject({
      expiresInMs: 75_000,
      playback: { positionMs: 175_000 },
    });
    advance(30_000);
    expect(await readNowPlaying()).toMatchObject({ playback: { positionMs: 180_000 } });
  });

  it("長さや位置が分からなければ null のまま返し、長さが無くても位置は進める", async () => {
    await play({ durationMs: null });
    advance(30_000);
    expect((await readNowPlaying()).playback).toEqual({
      positionMs: 40_000,
      durationMs: null,
      speed: 1,
    });

    await play({ durationMs: 0, positionMs: null });
    advance(30_000);
    expect((await readNowPlaying()).playback).toEqual({
      positionMs: null,
      durationMs: null,
      speed: 1,
    });
  });

  it("Pano の再生中を置き換え、アルバムや画像の情報を残さない", async () => {
    const info = {
      media_player: "Spotify",
      release_mbid: "11111111-1111-4111-8111-111111111111",
    };
    await submit({ type: "playing_now", payload: [listen({ title: "朝の歌", album: "A", info })] });
    await play();
    expect(await readNowPlaying()).toMatchObject({ title: "夜の歌", playback: { speed: 1 } });
    const rows = await sql`select album, media_player, release_mbid from music_now_playing`;
    expect([...rows]).toEqual([{ album: null, media_player: null, release_mbid: null }]);
  });

  it("期限内は Pano の再生中で上書きせず、履歴は保存し、期限が来たら引き継ぐ", async () => {
    await play();
    advance(74_999);
    const pano = { type: "playing_now", payload: [listen({ title: "朝の歌" })] };
    expect((await submit(pano)).status).toBe(200);
    expect(await readNowPlaying()).toMatchObject({ title: "夜の歌", expiresInMs: 1 });
    await submit({ type: "single", payload: [listen({ at: "2026-12-28T02:00:00Z" })] });
    expect(await countListens()).toBe(1);

    advance(1);
    await submit(pano);
    expect(await readNowPlaying()).toEqual({
      title: "朝の歌",
      artist: "Example",
      expiresInMs: 600_000,
    });
    const rows = await sql`select position_ms, playback_speed from music_now_playing`;
    expect([...rows]).toEqual([{ position_ms: null, playback_speed: null }]);
  });

  it("停止で消え、その後は Pano の再生中も次の再生状態も表示できる", async () => {
    await play();
    expect((await stop()).status).toBe(200);
    expect(await readNowPlaying()).toBeNull();
    await submit({ type: "playing_now", payload: [listen({ title: "朝の歌" })] });
    expect(await readNowPlaying()).toMatchObject({ title: "朝の歌" });
    await play();
    expect(await readNowPlaying()).toMatchObject({ title: "夜の歌" });
  });

  it.each([0.1, 8])("速度 %d を受け付ける", async (speed) => {
    expect((await play({ speed })).status).toBe(200);
    expect((await readNowPlaying()).playback.speed).toBe(speed);
  });

  it.each([
    ["空の曲名", { title: " " }],
    ["501 文字のアーティスト名", { artist: "a".repeat(501) }],
    ["NUL を含む曲名", { title: "a\0b" }],
    ["負の位置", { positionMs: -1 }],
    ["小数の位置", { positionMs: 1.5 }],
    ["位置の欠落", { positionMs: undefined }],
    ["integer に収まらない長さ", { durationMs: 2 ** 31 }],
    ["停止を表す速度", { speed: 0 }],
    ["遅すぎる速度", { speed: 0.09 }],
    ["速すぎる速度", { speed: 8.1 }],
    ["null の速度", { speed: null }],
    ["文字列の速度", { speed: "1" }],
  ])("%s は 400 で拒否する", async (_name, input) => {
    expect((await play(input)).status).toBe(400);
    expect(await readNowPlaying()).toBeNull();
  });

  it("壊れた JSON は 400、16 KiB を超える本文は 413 で拒否する", async () => {
    expect((await sendPlayback({ body: "{" })).status).toBe(400);
    expect((await sendPlayback({ body: " ".repeat(16 * 1024 + 1) })).status).toBe(413);
  });

  it("トークンが違えば 401、サーバーで未設定なら 503 で拒否し、保存しない", async () => {
    for (const authorization of [null, "token wrong", `Bearer ${TOKEN}`]) {
      expect(await sendPlayback({ authorization })).toMatchObject({
        status: 401,
        cacheControl: "no-store",
      });
    }
    vi.stubEnv("MUSIC_TOKEN", "");
    expect((await sendPlayback()).status).toBe(503);
    expect(await readNowPlaying()).toBeNull();
  });

  it("DB を使えないときは 503 を返し、曲名もトークンもログに出さない", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await sql`alter table music_now_playing rename to music_now_playing_unavailable`;
    try {
      expect((await play()).status).toBe(503);
    } finally {
      await sql`alter table music_now_playing_unavailable rename to music_now_playing`;
    }
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/夜の歌|integration-token/);
  });
});

describe("端末が送った画像", () => {
  type ImageInput = { width?: number; height?: number; color?: string };
  const createImage = ({ width = 192, height = 192, color = "red" }: ImageInput = {}) =>
    sharp({ create: { width, height, channels: 3, background: color } });
  const createJpeg = async (input?: ImageInput) =>
    (await createImage(input).jpeg().toBuffer()).toString("base64");
  /** 末尾に 0 を足しても JPEG として読めるので、大きさだけを境界に合わせられる */
  const createSizedJpeg = async (bytes: number) => {
    const sized = Buffer.alloc(bytes);
    (await createImage().jpeg().toBuffer()).copy(sized);
    return sized.toString("base64");
  };

  const play = async (input: Record<string, unknown> = {}) => {
    const { artwork, ...result } = await sendPlayback({
      body: JSON.stringify({ ...PLAYBACK, ...input }),
    });
    expect(result).toEqual({
      status: 200,
      cacheControl: "no-store",
      body: { status: "ok", code: 200, error: null },
    });
    return artwork;
  };
  const playPano = (title: string) => submit({ type: "playing_now", payload: [listen({ title })] });
  const readUrl = async (): Promise<string | undefined> =>
    (await readMusic("?view=now")).body.nowPlaying?.artworkUrl;
  const requireUrl = async () => {
    const url = await readUrl();
    expect(url).toMatch(/^\/api\/music\/artwork\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    return url as string;
  };
  const fetchArtwork = (url: string) =>
    getArtwork(new Request(`http://localhost${url}`), {
      params: Promise.resolve({ id: url.slice("/api/music/artwork/".length) }),
    });
  const expectNotFound = async (url: string) => {
    const response = await fetchArtwork(url);
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
  };
  const expectNoStoredImage = async () => {
    const rows = await sql`select artwork_id, artwork_jpeg from music_now_playing`;
    expect([...rows]).toEqual([{ artwork_id: null, artwork_jpeg: null }]);
  };

  it("再生中の曲だけに URL を出し、JPEG を保存させずに返す", async () => {
    await submit({ type: "single", payload: [listen({ at: "2026-12-28T02:00:00Z" })] });
    const artworkJpeg = await createJpeg({ width: 192, height: 96 });
    await play({ artworkJpeg });
    const url = await requireUrl();

    const { body } = await readMusic();
    expect(body.nowPlaying.artworkUrl).toBe(url);
    for (const [track] of [body.recent, body.topTracks, body.topWorks]) {
      expect(track.title).toBe("夜の歌");
      expect(track).not.toHaveProperty("artworkUrl");
    }
    expect(JSON.stringify(body)).not.toContain("/9j/");

    const response = await fetchArtwork(url);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { format, width, height } = await sharp(await response.arrayBuffer()).metadata();
    expect({ format, width, height }).toEqual({ format: "jpeg", width: 192, height: 96 });
  });

  it("向きを画素に反映し、位置情報などのメタデータを残さない", async () => {
    const source = await createImage({ width: 100, height: 50 })
      .withExif({ IFD0: { Copyright: "private-owner" }, IFD3: { GPSLatitudeRef: "N" } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(source).metadata()).exif).toBeDefined();
    await play({ artworkJpeg: source.toString("base64") });

    const image = Buffer.from(await (await fetchArtwork(await requireUrl())).arrayBuffer());
    const metadata = await sharp(image).metadata();
    expect(metadata).toMatchObject({ width: 50, height: 100 });
    for (const key of ["exif", "icc", "xmp", "iptc", "orientation"] as const) {
      expect(metadata[key]).toBeUndefined();
    }
    expect(image.includes("private-owner")).toBe(false);
  });

  it("8192 バイトの画像と最長の曲名は、合わせて 16 KiB に収まる", async () => {
    const name = "あ".repeat(500);
    await play({ title: name, artist: name, artworkJpeg: await createSizedJpeg(8192) });
    expect((await fetchArtwork(await requireUrl())).status).toBe(200);
  });

  it("keep なら、位置と期限を更新しても同じ画像を出し続ける", async () => {
    expect(await play({ artworkJpeg: await createJpeg() })).toBeNull();
    const url = await requireUrl();
    for (const positionMs of [40_000, 150_000]) {
      vi.setSystemTime(Date.now() + 74_999);
      expect(await play({ positionMs, artworkJpeg: "keep" })).toBeNull();
      expect((await readMusic("?view=now")).body.nowPlaying).toMatchObject({
        artworkUrl: url,
        expiresInMs: 75_000,
        playback: { positionMs },
      });
    }
    expect((await fetchArtwork(url)).status).toBe(200);
  });

  it("新しい画像には新しい URL を付け、前の URL は 404 にする", async () => {
    await play({ artworkJpeg: await createJpeg({ color: "red" }) });
    const first = await requireUrl();
    await play({ artworkJpeg: await createJpeg({ color: "blue" }) });
    const second = await requireUrl();
    expect(second).not.toBe(first);
    await expectNotFound(first);
    const { dominant } = await sharp(await (await fetchArtwork(second)).arrayBuffer()).stats();
    expect(dominant.b).toBeGreaterThan(dominant.r);
  });

  it.each([
    ["曲名が違う", { title: "朝の歌" }],
    ["曲名の表記だけが違う", { title: "[MV] 夜の歌" }],
    ["アーティストが違う", { artist: "example" }],
  ])("%s keep では引き継がず、元の曲に戻っても復活させない", async (_name, input) => {
    await play({ artworkJpeg: await createJpeg() });
    const url = await requireUrl();
    expect(await play({ ...input, artworkJpeg: "keep" })).toBe("missing");
    expect(await readUrl()).toBeUndefined();
    await expectNotFound(url);
    await expectNoStoredImage();
    expect(await play({ artworkJpeg: "keep" })).toBe("missing");
    expect(await readUrl()).toBeUndefined();
  });

  it("再生状態の行が消えた後の keep では missing を返し、画像を送り直せば返さない", async () => {
    await play({ artworkJpeg: await createJpeg() });
    await sql`truncate music_now_playing`;
    expect(await play({ artworkJpeg: "keep" })).toBe("missing");
    expect(await play({ artworkJpeg: await createJpeg() })).toBeNull();
    await requireUrl();
  });

  it("期限切れ・停止・Pano の後の keep では引き継がない", async () => {
    const interruptions = [
      () => vi.setSystemTime(Date.now() + 75_000),
      () => stop(),
      async () => {
        vi.setSystemTime(Date.now() + 75_000);
        await playPano(PLAYBACK.title);
        expect(await readUrl()).toBeUndefined();
        await expectNoStoredImage();
      },
    ];
    for (const interrupt of interruptions) {
      await play({ artworkJpeg: await createJpeg() });
      const url = await requireUrl();
      await interrupt();
      await expectNotFound(url);
      expect(await play({ artworkJpeg: "keep" })).toBe("missing");
      expect(await readUrl()).toBeUndefined();
      await expectNoStoredImage();
    }
  });

  it("期限内に届いた Pano の再生中では消さない", async () => {
    await play({ artworkJpeg: await createJpeg() });
    const url = await requireUrl();
    await playPano("朝の歌");
    expect(await readUrl()).toBe(url);
    expect((await fetchArtwork(url)).status).toBe(200);
  });

  it("前の曲の keep と次の曲の画像が同時に届いても、別の曲の画像を出さない", async () => {
    for (let round = 0; round < 10; round += 1) {
      await play({ artworkJpeg: await createJpeg({ color: "red" }) });
      const previousUrl = await requireUrl();
      const artworkJpeg = await createJpeg({ color: "blue" });
      await Promise.all([
        play({ artworkJpeg: "keep" }),
        play({ title: "朝の歌", artworkJpeg }),
        play({ artworkJpeg: "keep" }),
      ]);
      const { title, artworkUrl } = (await readMusic("?view=now")).body.nowPlaying;
      if (title === "朝の歌") {
        const image = await (await fetchArtwork(artworkUrl)).arrayBuffer();
        const { dominant } = await sharp(image).stats();
        expect(dominant.b).toBeGreaterThan(dominant.r);
      } else {
        // 次の曲を挟んだ後の keep には、引き継ぐ画像が無い
        expect(artworkUrl).toBeUndefined();
      }
      await expectNotFound(previousUrl);
    }
  });

  it.each<[string, () => unknown]>([
    ["項目の欠落", () => undefined],
    ["null", () => null],
    ["空文字", () => ""],
    ["文字列でない値", () => ({ data: 1 })],
    ["大文字の KEEP", () => "KEEP"],
    ["Base64 でない文字列", () => "これは画像ではない"],
    ["data URL", async () => `data:image/jpeg;base64,${await createJpeg()}`],
    ["改行を含む Base64", async () => (await createJpeg()).replace(/^(.{76})/, "$1\n")],
    ["パディングの無い Base64", async () => (await createSizedJpeg(4096)).replace(/=+$/, "")],
    ["URL 用の Base64", async () => (await createJpeg()).replaceAll("/", "_")],
    ["8193 バイト", () => createSizedJpeg(8193)],
    ["幅 193 px", () => createJpeg({ width: 193, height: 10 })],
    ["高さ 193 px", () => createJpeg({ width: 10, height: 193 })],
    ["幅も高さも 193 px", () => createJpeg({ width: 193, height: 193 })],
    ["先頭だけが JPEG", () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString("base64")],
    [
      "途中で切れた JPEG",
      async () =>
        Buffer.from(await createJpeg(), "base64")
          .subarray(0, -40)
          .toString("base64"),
    ],
    ["PNG", async () => (await createImage().png().toBuffer()).toString("base64")],
    ["WebP", async () => (await createImage().webp().toBuffer()).toString("base64")],
    [
      "SVG",
      () =>
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>').toString(
          "base64",
        ),
    ],
  ])("%s なら前の画像を消し、再生状態は保存する", async (_name, createValue) => {
    await play({ artworkJpeg: await createJpeg() });
    const url = await requireUrl();
    const artworkJpeg = await createValue();
    expect(await play({ positionMs: 50_000, artworkJpeg })).toBe(
      typeof artworkJpeg === "string" ? "missing" : null,
    );
    expect((await readMusic("?view=now")).body.nowPlaying).toEqual({
      title: "夜の歌",
      artist: "Example",
      expiresInMs: 75_000,
      playback: { positionMs: 50_000, durationMs: 180_000, speed: 1 },
    });
    await expectNotFound(url);
    await expectNoStoredImage();
  });

  it("手で指定した画像より優先し、画像が無くなれば指定した画像に戻す", async () => {
    vi.stubEnv(
      "MUSIC_YOUTUBE_COVERS",
      JSON.stringify([{ artist: "Example", title: "夜の歌", videoId: "AAAAAAAAAAA" }]),
    );
    await play({ artworkJpeg: await createJpeg() });
    await requireUrl();
    // 表示が端末の画像に替わっても、曲の動画は変わらない
    expect((await readMusic("?view=now")).body.nowPlaying.video).toEqual({
      provider: "youtube",
      id: "AAAAAAAAAAA",
    });
    expect(await play()).toBeNull();
    expect(await readUrl()).toBe("https://i.ytimg.com/vi/AAAAAAAAAAA/hqdefault.jpg");
  });

  it("画像の取得は、非公開・不正な ID・知らない ID なら 404 にする", async () => {
    await play({ artworkJpeg: await createJpeg() });
    const url = await requireUrl();
    await expectNotFound("/api/music/artwork/current");
    await expectNotFound(`/api/music/artwork/${crypto.randomUUID()}`);
    vi.stubEnv("MUSIC_PUBLIC", "false");
    await expectNotFound(url);
    vi.stubEnv("MUSIC_PUBLIC", "true");
    expect((await fetchArtwork(url)).status).toBe(200);
  });

  it("今の曲の取得では、SQL を増やさず画像の中身も DB から読まない", async () => {
    if (!getDb) throw new Error("DB is not ready");
    await play({ artworkJpeg: await createJpeg() });
    const spy = vi.spyOn(getDb().$client, "unsafe");
    await readMusic("?view=now");
    expect(spy.mock.calls.length).toBeLessThanOrEqual(2);
    for (const [query] of spy.mock.calls) expect(query).not.toContain("artwork_jpeg");
  });

  it("DB を使えないときは画像の取得も受信も 503 を返し、画像も曲名もログに出さない", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const artworkJpeg = await createJpeg();
    await play({ artworkJpeg });
    const url = await requireUrl();
    await sql`alter table music_now_playing rename to music_now_playing_unavailable`;
    try {
      const response = await fetchArtwork(url);
      expect(response.status).toBe(503);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const body = JSON.stringify({ ...PLAYBACK, artworkJpeg });
      expect(await sendPlayback({ body })).toMatchObject({ status: 503, artwork: null });
    } finally {
      await sql`alter table music_now_playing_unavailable rename to music_now_playing`;
    }
    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/夜の歌|\/9j\//);
  });
});

describe("停止の通知", () => {
  const STOPPED = {
    status: 200,
    cacheControl: "no-store",
    body: { status: "ok", code: 200, error: null },
  };

  it("今の曲だけを消し、履歴と回数は変えない。繰り返しても同じ結果で、次の曲は表示できる", async () => {
    await submit({ type: "single", payload: [listen({ at: "2026-12-28T02:00:00Z" })] });
    const before = (await readMusic()).body;
    await submit({ type: "playing_now", payload: [listen()] });
    expect((await readMusic()).body.nowPlaying).toMatchObject({ title: "夜の歌" });

    expect(await stop()).toEqual(STOPPED);
    expect((await readMusic()).body).toEqual(before);
    expect(await stop()).toEqual(STOPPED);
    expect((await readMusic()).body).toEqual(before);

    await submit({ type: "playing_now", payload: [listen({ title: "朝の歌" })] });
    expect((await readMusic()).body.nowPlaying).toMatchObject({ title: "朝の歌" });
  });

  it.each([
    [null, ""],
    ["token wrong", ""],
    [null, `?token=${TOKEN}`],
  ])("認証 %s、クエリ %j では 401 で拒否し、今の曲を残す", async (authorization, query) => {
    await submit({ type: "playing_now", payload: [listen()] });
    const result = await stop({ authorization, query });
    expect(result).toMatchObject({ status: 401, cacheControl: "no-store" });
    expect((await readMusic()).body.nowPlaying).toMatchObject({ title: "夜の歌" });
  });

  it("公開 API が 404 の間も停止を受け付け、再公開後に古い曲を出さない", async () => {
    await submit({ type: "playing_now", payload: [listen()] });
    vi.stubEnv("MUSIC_PUBLIC", "false");
    expect(await stop()).toEqual(STOPPED);
    expect((await readMusic()).status).toBe(404);

    vi.stubEnv("MUSIC_PUBLIC", "true");
    expect((await readMusic()).body.nowPlaying).toBeNull();
  });

  it("サーバーのトークンが未設定なら 503 で拒否し、今の曲を残す", async () => {
    await submit({ type: "playing_now", payload: [listen()] });
    vi.stubEnv("MUSIC_TOKEN", "");
    expect(await stop()).toMatchObject({ status: 503, cacheControl: "no-store" });
    expect((await readMusic()).body.nowPlaying).toMatchObject({ title: "夜の歌" });
  });

  it("DB を使えないときは 503 を返し、曲名もトークンもログに出さない", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await submit({ type: "playing_now", payload: [listen()] });
    await sql`alter table music_now_playing rename to music_now_playing_unavailable`;
    try {
      expect(await stop()).toMatchObject({
        status: 503,
        cacheControl: "no-store",
        body: { status: "error", code: 503 },
      });
    } finally {
      await sql`alter table music_now_playing_unavailable rename to music_now_playing`;
    }
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/夜の歌|integration-token/);
    expect((await readMusic()).body.nowPlaying).toMatchObject({ title: "夜の歌" });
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

  it("動画の題名は元のまま保存し、整形した曲名で表示と集計をまとめる", async () => {
    const titles = ["[MV] Night / Example", "Night", "【Official Music Video】Night (Live)"];
    await submit({
      type: "import",
      payload: titles.map((title, index) => listen({ at: `2026-12-28T0${index}:00:00Z`, title })),
    });
    await submit({ type: "playing_now", payload: [listen({ title: titles[0] })] });

    const { body } = await readMusic();
    expect(body.nowPlaying.title).toBe("Night");
    expect(body.recent.map((track: { title: string }) => track.title)).toEqual([
      "Night (Live)",
      "Night",
      "Night",
    ]);
    expect(body.topTracks).toEqual([
      { title: "Night", artist: "Example", count: 2 },
      { title: "Night (Live)", artist: "Example", count: 1 },
    ]);
    const stored = await sql`select title from music_listen order by listened_at`;
    expect(stored.map(({ title }) => title)).toEqual(titles);
    const [playing] = await sql`select title from music_now_playing`;
    expect(playing.title).toBe(titles[0]);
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

describe("画面ごとの取得", () => {
  const REGISTERED = { title: "夜の歌", artist: "Example" };
  const { trackKey } = buildListenKeys(REGISTERED);

  async function countQueries(query: string) {
    if (!getDb) throw new Error("DB is not ready");
    const spy = vi.spyOn(getDb().$client, "unsafe");
    const { status, body } = await readMusic(query);
    const queries = spy.mock.calls.length;
    spy.mockRestore();
    expect(status).toBe(200);
    return { queries, body };
  }

  const submitHistory = () =>
    submit({
      type: "import",
      payload: [
        ...Array.from({ length: 21 }, (_, index) =>
          listen({ at: new Date(NOW.getTime() - (index + 1) * 60_000).toISOString() }),
        ),
        listen({ at: "2026-12-10T00:00:00Z", title: "昔の歌" }),
      ],
    });

  it("home は now と同じ形で最近の記録だけを 1 件に絞り、再生中も期限で消す", async () => {
    expect((await readMusic("?view=home")).body).toEqual({ nowPlaying: null, recent: [] });

    await submitHistory();
    await sendPlayback({ body: JSON.stringify({ ...PLAYBACK, title: "朝の歌" }) });
    for (const elapsed of [0, 74_999, 75_000]) {
      vi.setSystemTime(NOW.getTime() + elapsed);
      const now = (await readMusic("?view=now")).body;
      const home = await readMusic("?view=home");
      expect(now.recent).toHaveLength(20);
      expect(home.body).toEqual({ ...now, recent: now.recent.slice(0, 1) });
      expect(home.body.nowPlaying?.expiresInMs ?? 0).toBe(75_000 - elapsed);
      expect(home.cacheControl).toBe("no-store");
    }
  });

  it("ranking は期間と 3 つの順位だけを、省略時の応答と同じ内容で返す", async () => {
    await submitHistory();
    await submit({ type: "playing_now", payload: [listen()] });
    for (const [query, period] of [
      ["", "7d"],
      ["&period=7d", "7d"],
      ["&period=30d", "30d"],
      ["&period=all", "all"],
    ]) {
      const { body, cacheControl } = await readMusic(`?view=ranking${query}`);
      const { nowPlaying: _, recent: __, ...ranking } = (await readMusic(`?period=${period}`)).body;
      expect(body).toEqual(ranking);
      expect(Object.keys(body)).toEqual(["period", "topTracks", "topWorks", "topArtists"]);
      expect(body.period).toBe(period);
      expect(body.topArtists).toEqual([{ artist: "Example", count: period === "7d" ? 21 : 22 }]);
      expect(cacheControl).toBe("no-store");
    }
    expect((await readMusic("?view=ranking&period=1y")).status).toBe(400);
  });

  it.each([
    "now",
    "home",
    "ranking",
  ])("%s も非公開なら 404、DB の障害中は 503 を返し、復旧すれば戻る", async (view) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await submitHistory();
    vi.stubEnv("MUSIC_PUBLIC", "false");
    expect(await readMusic(`?view=${view}`)).toEqual({
      status: 404,
      cacheControl: "no-store",
      body: { error: "Not found" },
    });

    vi.stubEnv("MUSIC_PUBLIC", "true");
    await sql`alter table music_listen rename to music_listen_unavailable`;
    try {
      expect(await readMusic(`?view=${view}`)).toEqual({
        status: 503,
        cacheControl: "no-store",
        body: { error: "Unavailable" },
      });
    } finally {
      await sql`alter table music_listen_unavailable rename to music_listen`;
    }
    expect(JSON.stringify(log.mock.calls)).not.toContain("夜の歌");
    expect((await readMusic(`?view=${view}`)).status).toBe(200);
  });

  it("停止中は 1 回、再生中でも 2 回までの SQL で now と home を返し、順位は 1 回で返す", async () => {
    await submitHistory();
    for (const view of ["now", "home"]) {
      expect((await countQueries(`?view=${view}`)).queries).toBe(1);
    }
    await submit({ type: "playing_now", payload: [listen({ title: "初めての歌" })] });
    for (const view of ["now", "home"]) {
      const { queries, body } = await countQueries(`?view=${view}`);
      expect(queries).toBeLessThanOrEqual(2);
      expect(body.nowPlaying.title).toBe("初めての歌");
    }
    expect((await countQueries("?view=ranking")).queries).toBe(1);
    expect((await countQueries("?period=all")).queries).toBeLessThanOrEqual(3);
  });

  it.each([
    ["期限内の画像は出す", "https://example.com/a.jpg", 1, "https://example.com/a.jpg"],
    ["期限ちょうどの画像は出さない", "https://example.com/a.jpg", 0, undefined],
    ["画像なしの結果は出さない", null, 1, undefined],
  ])("%s。履歴に無い再生中の曲でも同じ", async (_name, url, remainingMs, expected) => {
    await sql`insert into music_artwork ${sql({
      track_key: trackKey,
      url,
      expires_at: new Date(NOW.getTime() + remainingMs),
    })}`;
    await submit({ type: "playing_now", payload: [listen()] });
    const readPlaying = async () => (await readMusic("?view=home")).body.nowPlaying.artworkUrl;
    expect(await readPlaying()).toBe(expected);

    await submit({ type: "single", payload: [listen({ at: "2026-12-28T02:00:00Z" })] });
    expect(await readPlaying()).toBe(expected);
    const { recent, topTracks, topWorks } = (await readMusic()).body;
    for (const [track] of [recent, topTracks, topWorks]) expect(track.artworkUrl).toBe(expected);
  });

  const APPLE_URL = "https://is1-ssl.mzstatic.com/image/thumb/Music/a/b/cover.jpg/100x100bb.jpg";
  const ITUNES_URL = "https://itunes.apple.com/jp/album/night/100?i=200&app=itunes";

  it.each([
    [
      "組で保存した画像とリンクは両方出す",
      { url: APPLE_URL, itunes_url: ITUNES_URL, remainingMs: 1 },
      { artworkUrl: APPLE_URL, itunesUrl: ITUNES_URL },
    ],
    [
      "期限ちょうどならどちらも出さない",
      { url: APPLE_URL, itunes_url: ITUNES_URL, remainingMs: 0 },
      {},
    ],
    [
      "リンクの無い Apple の画像は出さない",
      { url: APPLE_URL, itunes_url: null, remainingMs: 1 },
      {},
    ],
    [
      "Apple 以外の画像にはリンクを付けない",
      { url: "https://example.com/a.jpg", itunes_url: ITUNES_URL, remainingMs: 1 },
      { artworkUrl: "https://example.com/a.jpg" },
    ],
    ["画像が無ければリンクも出さない", { url: null, itunes_url: ITUNES_URL, remainingMs: 1 }, {}],
  ])("Apple の画像と購入リンク: %s", async (_name, { url, itunes_url, remainingMs }, expected) => {
    await sql`insert into music_artwork ${sql({
      track_key: trackKey,
      url,
      itunes_url,
      expires_at: new Date(NOW.getTime() + remainingMs),
    })}`;
    await submit({ type: "playing_now", payload: [listen()] });
    const readArtwork = ({
      artworkUrl,
      itunesUrl,
    }: {
      artworkUrl?: string;
      itunesUrl?: string;
    }) => ({
      artworkUrl,
      itunesUrl,
    });
    // 履歴に無い再生中の曲は、別の問い合わせで画像を引く
    expect(readArtwork((await readMusic("?view=home")).body.nowPlaying)).toEqual(expected);

    await submit({ type: "single", payload: [listen({ at: "2026-12-28T02:00:00Z" })] });
    const { nowPlaying, recent, topTracks, topWorks } = (await readMusic()).body;
    for (const track of [nowPlaying, recent[0], topTracks[0], topWorks[0]]) {
      expect(readArtwork(track)).toEqual(expected);
    }
  });

  it("端末・手動・リリースの画像を優先するときは、購入リンクを出さない", async () => {
    await sql`insert into music_artwork ${sql({
      track_key: trackKey,
      url: APPLE_URL,
      itunes_url: ITUNES_URL,
      expires_at: new Date(NOW.getTime() + 60_000),
    })}`;
    await submit({ type: "single", payload: [listen({ at: "2026-12-28T02:00:00Z" })] });
    const image = sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } });
    const artworkJpeg = (await image.jpeg().toBuffer()).toString("base64");
    await sendPlayback({
      body: JSON.stringify({ ...PLAYBACK, title: "夜の歌", artist: "Example", artworkJpeg }),
    });
    const withPhone = (await readMusic()).body;
    expect(withPhone.nowPlaying.artworkUrl).toMatch(/^\/api\/music\/artwork\//);
    expect(withPhone.nowPlaying).not.toHaveProperty("itunesUrl");
    expect(withPhone.recent[0]).toMatchObject({ artworkUrl: APPLE_URL, itunesUrl: ITUNES_URL });

    expect((await stop()).status).toBe(200);
    const info = { release_mbid: "11111111-1111-4111-8111-111111111111" };
    await submit({ type: "single", payload: [listen({ at: "2026-12-28T02:30:00Z", info })] });
    await submit({ type: "playing_now", payload: [listen({ info })] });
    const readTracks = async () => {
      const { nowPlaying, recent, topTracks, topWorks } = (await readMusic()).body;
      return [nowPlaying, recent[0], topTracks[0], topWorks[0]];
    };
    for (const track of await readTracks()) {
      expect(track.artworkUrl).toMatch(/^https:\/\/coverartarchive\.org\//);
      expect(track).not.toHaveProperty("itunesUrl");
    }

    vi.stubEnv(
      "MUSIC_YOUTUBE_COVERS",
      JSON.stringify([{ title: "夜の歌", artist: "Example", videoId: "AAAAAAAAAAA" }]),
    );
    for (const track of await readTracks()) {
      expect(track.artworkUrl).toBe("https://i.ytimg.com/vi/AAAAAAAAAAA/hqdefault.jpg");
      expect(track).not.toHaveProperty("itunesUrl");
    }
  });

  it.each([
    [
      "YouTube の画像",
      "https://i.ytimg.com/vi/aB3_-xyz012/hqdefault.jpg",
      { provider: "youtube", id: "aB3_-xyz012" },
    ],
    [
      "ニコニコの画像",
      "https://nicovideo.cdn.nimg.jp/thumbnails/100/100.200",
      { provider: "niconico", id: "sm100" },
    ],
    ["番号の食い違う画像", "https://nicovideo.cdn.nimg.jp/thumbnails/100/101.200", undefined],
    ["動画のものではない画像", "https://example.com/a.jpg", undefined],
    ["画像なし", null, undefined],
  ])("%sから特定できる動画だけを、どの表示にも同じ形で出す", async (_name, url, expected) => {
    await sql`insert into music_artwork ${sql({
      track_key: trackKey,
      url,
      expires_at: new Date(NOW.getTime() + 1),
    })}`;
    await submit({ type: "single", payload: [listen({ at: "2026-12-28T02:00:00Z" })] });
    await submit({ type: "playing_now", payload: [listen()] });

    if (expected?.provider === "youtube") {
      for (const query of ["", "?view=home", "?view=now", "?view=ranking"]) {
        for (const cookie of ["", "music-youtube=0", "other-music-youtube=1"]) {
          const { status, body } = await readMusic(query, cookie);
          expect(status).toBe(200);
          expect(JSON.stringify(body)).not.toContain(expected.id);
        }
      }
    }
    const cookie = "a=b; music-youtube=1";
    const home = (await readMusic("?view=home", cookie)).body;
    const { nowPlaying, recent, topTracks, topWorks } = (await readMusic("", cookie)).body;
    for (const track of [
      home.nowPlaying,
      home.recent[0],
      nowPlaying,
      recent[0],
      topTracks[0],
      topWorks[0],
    ]) {
      expect(track.title).toBe("夜の歌");
      if (expected) expect(track.video).toEqual(expected);
      else expect(track).not.toHaveProperty("video");
    }
  });
});

describe("曲の画像", () => {
  const OLD_RELEASE = "11111111-1111-4111-8111-111111111111";
  const NEW_RELEASE = "22222222-2222-4222-8222-222222222222";
  const releaseUrl = (id: string) => `https://coverartarchive.org/release/${id}/front-250`;
  const VIDEO_ID = "aB3_-xyz012";
  const VIDEO_URL = "https://i.ytimg.com/vi/aB3_-xyz012/hqdefault.jpg";

  it("リリース ID の画像を 3 つの表示に出し、順位では期間内で最後に届いた ID を使う", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await submit({
      type: "import",
      payload: [
        listen({ at: "2026-12-10T00:00:00Z", info: { release_mbid: OLD_RELEASE } }),
        listen({ at: "2026-12-28T00:00:00Z", info: { release_mbid: OLD_RELEASE } }),
        listen({ at: "2026-12-28T01:00:00Z", info: { release_mbid: NEW_RELEASE } }),
        listen({ at: "2026-12-28T02:00:00Z" }),
      ],
    });
    await submit({
      type: "playing_now",
      payload: [listen({ info: { release_mbid: NEW_RELEASE.toUpperCase() } })],
    });

    const { body } = await readMusic();
    expect(body.nowPlaying.artworkUrl).toBe(releaseUrl(NEW_RELEASE));
    expect(body.recent.map((track: { artworkUrl?: string }) => track.artworkUrl)).toEqual([
      undefined,
      releaseUrl(NEW_RELEASE),
      releaseUrl(OLD_RELEASE),
      releaseUrl(OLD_RELEASE),
    ]);
    expect(body.topTracks).toEqual([
      { title: "夜の歌", artist: "Example", artworkUrl: releaseUrl(NEW_RELEASE), count: 3 },
    ]);
    expect(body.topArtists).toEqual([{ artist: "Example", count: 3 }]);
    expect(fetchSpy).not.toHaveBeenCalled();

    // 次の曲に、前の曲の画像を残さない
    await submit({ type: "playing_now", payload: [listen({ title: "朝の歌" })] });
    expect((await readMusic()).body.nowPlaying).not.toHaveProperty("artworkUrl");
  });

  it.each([
    "not-a-uuid",
    "../../evil",
    "",
    42,
    { id: OLD_RELEASE },
  ])("リリース ID が %j でも記録は保存し、画像と送られた URL は出さない", async (release_mbid) => {
    const info = { release_mbid, artwork_url: "https://evil.example/cover.jpg" };
    const result = await submit({
      type: "single",
      payload: [listen({ at: "2026-12-28T02:00:00Z", info })],
    });
    expect(result.status).toBe(200);
    expect((await readMusic()).body.recent).toEqual([
      { title: "夜の歌", artist: "Example", listenedOn: "2026-12-28" },
    ]);
  });

  it("手で指定した画像は、表記ゆれをそろえて一致した曲だけに出し、リリースの画像より優先する", async () => {
    vi.stubEnv(
      "MUSIC_YOUTUBE_COVERS",
      JSON.stringify([
        null,
        { artist: "Example", title: "Night (Live)", videoId: "too-short" },
        { artist: "Example", title: "Night (Live)", videoId: "aaaaaaaa/../" },
        { artist: "ＥＸＡＭＰＬＥ", title: "night", videoId: VIDEO_ID },
      ]),
    );
    const info = { release_mbid: OLD_RELEASE };
    await submit({
      type: "import",
      payload: [
        listen({ at: "2026-12-28T00:00:00Z", title: "Night", artist: "Example 2" }),
        listen({ at: "2026-12-28T01:00:00Z", title: "Night (Live)" }),
        listen({ at: "2026-12-28T02:00:00Z", title: "[MV] Night / Example", info }),
      ],
    });
    await submit({ type: "playing_now", payload: [listen({ title: "NIGHT" })] });

    const { body } = await readMusic();
    expect(body.nowPlaying.artworkUrl).toBe(VIDEO_URL);
    for (const tracks of [body.recent, body.topTracks]) {
      expect(tracks.map((track: { artworkUrl?: string }) => track.artworkUrl)).toEqual([
        VIDEO_URL,
        undefined,
        undefined,
      ]);
    }
  });

  it.each([
    "{",
    "null",
    "{}",
    '"text"',
  ])("画像の設定が %s でも、曲は表示し続ける", async (value) => {
    vi.stubEnv("MUSIC_YOUTUBE_COVERS", value);
    await submit({ type: "single", payload: [listen({ at: "2026-12-28T02:00:00Z" })] });
    const { status, body } = await readMusic();
    expect(status).toBe(200);
    expect(body.recent).toHaveLength(1);
  });
});

describe("カバーと作品", () => {
  const ORIGINAL = { title: "Night", artist: "Original Band" };
  const COVER = { title: "Night / Original Band cover", artist: "Singer A" };
  const OTHER_COVER = { title: "ナイト", artist: "Singer B" };
  const COVER_OF_NIGHT = { originalTitle: "Night", originalArtist: "Original Band" };
  type Named = { title: string; artist: string };

  async function registerWork({
    track,
    original = ORIGINAL,
    isCover = true,
  }: {
    track: Named;
    original?: Named;
    isCover?: boolean;
  }) {
    await sql`insert into music_track_work ${sql({
      track_key: buildListenKeys(track).trackKey,
      work_key: buildListenKeys(original).trackKey,
      original_title: original.title,
      original_artist: original.artist,
      is_cover: isCover,
    })}`;
  }

  async function play(...listens: (Named & { at: string; info?: Record<string, unknown> })[]) {
    const { status } = await submit({ type: "import", payload: listens.map(listen) });
    expect(status).toBe(200);
  }

  it("登録前からの記録も合わせて作品を数え、録音とアーティストの回数は変えない", async () => {
    const coverRelease = "33333333-3333-4333-8333-333333333333";
    await play(
      {
        ...ORIGINAL,
        at: "2026-12-28T00:00:00Z",
        info: { release_mbid: "44444444-4444-4444-8444-444444444444" },
      },
      { ...ORIGINAL, at: "2026-12-28T00:10:00Z" },
      { ...COVER, at: "2026-12-28T00:20:00Z", info: { release_mbid: coverRelease } },
    );
    const before = (await readMusic()).body;
    expect(before.topWorks).toHaveLength(2);

    await registerWork({ track: COVER });
    await registerWork({ track: OTHER_COVER });
    await play(
      { ...COVER, at: "2026-12-28T00:30:00Z" },
      { ...OTHER_COVER, at: "2026-12-28T00:25:00Z" },
    );

    const { body } = await readMusic();
    const cover = {
      ...COVER,
      artworkUrl: `https://coverartarchive.org/release/${coverRelease}/front-250`,
      cover: COVER_OF_NIGHT,
    };
    expect(body.topWorks).toEqual([{ ...cover, count: 5, recordingCount: 3 }]);
    expect(body.topTracks).toEqual([
      { ...cover, count: 2 },
      {
        ...ORIGINAL,
        artworkUrl:
          "https://coverartarchive.org/release/44444444-4444-4444-8444-444444444444/front-250",
        count: 2,
      },
      { ...OTHER_COVER, cover: COVER_OF_NIGHT, count: 1 },
    ]);
    expect(body.topArtists).toEqual([
      { artist: "Singer A", count: 2 },
      { artist: "Original Band", count: 2 },
      { artist: "Singer B", count: 1 },
    ]);
  });

  it("最後に聴いた録音に画像が無ければ、別の録音の画像を借りない", async () => {
    await registerWork({ track: OTHER_COVER });
    await play(
      {
        ...ORIGINAL,
        at: "2026-12-28T00:00:00Z",
        info: { release_mbid: "44444444-4444-4444-8444-444444444444" },
      },
      { ...OTHER_COVER, at: "2026-12-28T01:00:00Z" },
    );
    expect((await readMusic()).body.topWorks).toEqual([
      { ...OTHER_COVER, cover: COVER_OF_NIGHT, count: 2, recordingCount: 2 },
    ]);

    await play({ ...ORIGINAL, at: "2026-12-28T02:00:00Z" });
    const [work] = (await readMusic()).body.topWorks;
    expect(work).toMatchObject({ ...ORIGINAL, count: 3, recordingCount: 2 });
    expect(work).not.toHaveProperty("cover");
  });

  it("カバーしか聴いていなければ、原曲のアーティストには 1 回も数えない", async () => {
    await registerWork({ track: COVER });
    await play({ ...COVER, at: "2026-12-28T00:00:00Z" });
    const { body } = await readMusic();
    expect(body.topArtists).toEqual([{ artist: "Singer A", count: 1 }]);
    expect(body.topWorks).toEqual([
      { ...COVER, cover: COVER_OF_NIGHT, count: 1, recordingCount: 1 },
    ]);
  });

  it("同時刻に聴いた録音が並んでも、実在する 1 つの録音を選ぶ", async () => {
    await registerWork({ track: COVER });
    const at = "2026-12-28T00:00:00Z";
    await play({ ...ORIGINAL, at }, { ...COVER, at });
    const { body } = await readMusic();
    const { count, recordingCount, ...representative } = body.topWorks[0];
    expect({ count, recordingCount }).toEqual({ count: 2, recordingCount: 2 });
    const { listenedOn: _, ...mostRecent } = body.recent[0];
    expect(representative).toEqual(mostRecent);
  });

  it("登録の無い同名の曲は、アーティストが違えば別の作品のままにする", async () => {
    await play(
      { title: "Home", artist: "Band A", at: "2026-12-28T00:00:00Z" },
      { title: "Home", artist: "Band B", at: "2026-12-28T01:00:00Z" },
    );
    expect((await readMusic()).body.topWorks).toEqual([
      { title: "Home", artist: "Band B", count: 1, recordingCount: 1 },
      { title: "Home", artist: "Band A", count: 1, recordingCount: 1 },
    ]);
  });

  it("録音ごとでは 10 位に入らない作品も、合算してから 10 件に絞る", async () => {
    const covers = ["A", "B", "C"].map((name) => ({ title: "Night", artist: `Singer ${name}` }));
    for (const track of covers) await registerWork({ track });
    const rivals = Array.from({ length: 11 }, (_, index) => ({
      title: `Rival ${String(index).padStart(2, "0")}`,
      artist: "Rival",
    }));
    await play(
      ...covers.map((track, index) => ({ ...track, at: `2026-12-27T00:0${index}:00Z` })),
      ...rivals.flatMap((track, index) =>
        ["00", "01"].map((hour) => ({
          ...track,
          at: `2026-12-28T${hour}:${String(index).padStart(2, "0")}:00Z`,
        })),
      ),
    );
    const { body } = await readMusic();
    expect(body.topTracks).toHaveLength(10);
    expect(JSON.stringify(body.topTracks)).not.toContain("Singer");
    expect(
      body.topWorks.map(({ title, count }: { title: string; count: number }) => [title, count]),
    ).toEqual([
      ["Night", 3],
      ...rivals
        .slice(2)
        .reverse()
        .map(({ title }) => [title, 2]),
    ]);
  });

  it("作品の回数・録音の数・代表の録音は、選んだ期間の中だけで決める", async () => {
    await registerWork({ track: COVER });
    await play(
      { ...COVER, at: "2026-12-21T14:59:59Z" },
      { ...ORIGINAL, at: "2026-12-21T15:00:00Z" },
      { ...COVER, at: "2026-11-28T14:59:59Z" },
    );
    const works = async (period: string) => (await readMusic(`?period=${period}`)).body.topWorks;
    expect(await works("7d")).toEqual([{ ...ORIGINAL, count: 1, recordingCount: 1 }]);
    expect(await works("30d")).toEqual([{ ...ORIGINAL, count: 2, recordingCount: 2 }]);
    expect(await works("all")).toEqual([{ ...ORIGINAL, count: 3, recordingCount: 2 }]);
  });

  it("再生中・最近・順位で、登録済み・表記だけ・通常の曲を区別する", async () => {
    const labeled = { title: "【歌ってみた】朝の歌", artist: "Singer A" };
    const regular = { title: "Undercover", artist: "Example" };
    await registerWork({ track: COVER });
    await play(
      { ...COVER, at: "2026-12-28T02:00:00Z" },
      { ...labeled, at: "2026-12-28T01:00:00Z" },
      { ...regular, at: "2026-12-28T00:00:00Z" },
    );
    const tracks = [{ ...COVER, cover: COVER_OF_NIGHT }, { ...labeled, cover: null }, regular];

    const { body } = await readMusic();
    expect(body.recent).toEqual(tracks.map((track) => ({ ...track, listenedOn: "2026-12-28" })));
    expect(body.topTracks).toEqual(tracks.map((track) => ({ ...track, count: 1 })));
    expect(body.topWorks).toEqual(
      tracks.map((track) => ({ ...track, count: 1, recordingCount: 1 })),
    );
    for (const [index, played] of [COVER, labeled, regular].entries()) {
      await submit({
        type: "playing_now",
        payload: [listen({ ...played, title: `[MV] ${played.title}` })],
      });
      const { nowPlaying } = (await readMusic("?view=now")).body;
      expect(nowPlaying).toEqual({ ...tracks[index], expiresInMs: 10 * 60_000 });
    }
  });

  it("カバーでないと登録した別表記は、曲名の表記より優先し、原曲と合算する", async () => {
    const alias = { title: "Night (Cover)", artist: "Original Band Official" };
    await play(
      { ...ORIGINAL, at: "2026-12-28T00:00:00Z" },
      { ...alias, at: "2026-12-28T01:00:00Z" },
    );
    expect((await readMusic()).body.recent[0].cover).toBeNull();

    await registerWork({ track: alias, isCover: false });
    const { body } = await readMusic();
    expect(body.recent[0]).toEqual({ ...alias, listenedOn: "2026-12-28" });
    expect(body.topWorks).toEqual([{ ...alias, count: 2, recordingCount: 2 }]);
  });

  it("対応や記録を消すと、次の表示から元に戻る", async () => {
    await registerWork({ track: OTHER_COVER });
    await play(
      { ...ORIGINAL, at: "2026-12-28T00:00:00Z" },
      { ...OTHER_COVER, at: "2026-12-28T01:00:00Z" },
    );
    expect((await readMusic()).body.topWorks).toHaveLength(1);

    await sql`delete from music_track_work`;
    expect((await readMusic()).body.topWorks).toEqual([
      { ...OTHER_COVER, count: 1, recordingCount: 1 },
      { ...ORIGINAL, count: 1, recordingCount: 1 },
    ]);

    await sql`delete from music_listen where artist = ${OTHER_COVER.artist}`;
    expect((await readMusic()).body.topWorks).toEqual([
      { ...ORIGINAL, count: 1, recordingCount: 1 },
    ]);
  });
});

describe("確認済みの日本語名", () => {
  type Named = { title: string; artist: string };
  const ENGLISH = { title: "Night Song", artist: "Night Band" };
  const JAPANESE = { title: "夜の歌", artist: "夜の楽団" };
  const DEEZER_TRACK_ID = 9_007_199_254_740;
  const DEEZER_ARTIST_ID = 8_007_199_254_740;

  async function localize({ from, to }: { from: Named; to: Named }) {
    const { trackKey, artistKey } = buildListenKeys(to);
    await sql`insert into music_track_localization ${sql({
      track_key: buildListenKeys(from).trackKey,
      localized_track_key: trackKey,
      localized_artist_key: artistKey,
      ...to,
      deezer_track_id: DEEZER_TRACK_ID,
      deezer_artist_id: DEEZER_ARTIST_ID,
    })}`;
  }

  async function registerWork({
    track,
    original,
    isCover = true,
  }: {
    track: Named;
    original: Named;
    isCover?: boolean;
  }) {
    await sql`insert into music_track_work ${sql({
      track_key: buildListenKeys(track).trackKey,
      work_key: buildListenKeys(original).trackKey,
      original_title: original.title,
      original_artist: original.artist,
      is_cover: isCover,
    })}`;
  }

  async function play(...listens: (Named & { at: string; info?: Record<string, unknown> })[]) {
    const { status } = await submit({ type: "import", payload: listens.map(listen) });
    expect(status).toBe(200);
  }

  it("すべての表示で日本語名を使い、日英の回数を合算し、照合の ID やキーは出さない", async () => {
    await localize({ from: ENGLISH, to: JAPANESE });
    await play(
      { ...JAPANESE, at: "2026-12-28T00:00:00Z" },
      { ...ENGLISH, at: "2026-12-28T01:00:00Z" },
      { title: "[MV] NIGHT SONG", artist: "Night Band - Topic", at: "2026-12-28T02:00:00Z" },
    );
    await submit({ type: "playing_now", payload: [listen(ENGLISH)] });

    const { body } = await readMusic();
    const recent = { ...JAPANESE, listenedOn: "2026-12-28" };
    expect(body).toEqual({
      period: "7d",
      nowPlaying: { ...JAPANESE, expiresInMs: 600_000 },
      recent: [recent, recent, recent],
      topTracks: [{ ...JAPANESE, count: 3 }],
      topWorks: [{ ...JAPANESE, count: 3, recordingCount: 1 }],
      topArtists: [{ artist: JAPANESE.artist, count: 3 }],
    });
    expect((await readMusic("?view=home")).body).toEqual({
      nowPlaying: body.nowPlaying,
      recent: [recent],
    });
    const stored = await sql`select title, artist from music_listen order by listened_at`;
    expect(stored[1]).toEqual(ENGLISH);
  });

  it("履歴に無い再生中の曲も日本語名で返し、SQL の回数を増やさない", async () => {
    if (!getDb) throw new Error("DB is not ready");
    await localize({ from: ENGLISH, to: JAPANESE });
    await submit({ type: "playing_now", payload: [listen(ENGLISH)] });
    const spy = vi.spyOn(getDb().$client, "unsafe");
    for (const [view, limit] of [
      ["now", 2],
      ["home", 2],
      ["ranking", 1],
    ] as const) {
      spy.mockClear();
      const { body } = await readMusic(`?view=${view}`);
      expect(spy.mock.calls.length).toBeLessThanOrEqual(limit);
      if (view !== "ranking") expect(body.nowPlaying).toMatchObject(JAPANESE);
    }
  });

  it.each([
    [ENGLISH, JAPANESE],
    [JAPANESE, ENGLISH],
  ])("別表記の画像と購入先を一緒に補う %o → %o", async (source, target) => {
    const artworkUrl = "https://is1-ssl.mzstatic.com/image/thumb/Music/a/b/cover.jpg/100x100bb.jpg";
    const itunesUrl = "https://itunes.apple.com/jp/album/night/100?i=200&app=itunes";
    await localize({ from: ENGLISH, to: JAPANESE });
    await sql`insert into music_artwork ${sql({
      track_key: buildListenKeys(source).trackKey,
      url: artworkUrl,
      itunes_url: itunesUrl,
      expires_at: new Date(NOW.getTime() + 60_000),
    })}`;
    await sql`insert into music_artwork ${sql({
      track_key: buildListenKeys(target).trackKey,
      url: null,
      expires_at: new Date(NOW.getTime() + 60_000),
    })}`;
    await submit({ type: "playing_now", payload: [listen(target)] });
    expect((await readMusic("?view=home")).body.nowPlaying).toMatchObject({
      artworkUrl,
      itunesUrl,
    });
    await play({ ...target, at: "2026-12-28T00:00:00Z" });
    const readTracks = async () => {
      const { nowPlaying, recent, topTracks, topWorks } = (await readMusic()).body;
      return [nowPlaying, recent[0], topTracks[0], topWorks[0]];
    };
    for (const track of await readTracks()) expect(track).toMatchObject({ artworkUrl, itunesUrl });
    const own = "https://example.com/own.jpg";
    await sql`update music_artwork set url = ${own} where track_key = ${buildListenKeys(target).trackKey}`;
    for (const track of await readTracks()) {
      expect(track.artworkUrl).toBe(own);
      expect(track).not.toHaveProperty("itunesUrl");
    }
  });

  it("別表記の画像が複数ある場合は補わず、期限切れと同意のない動画を表示しない", async () => {
    const alias = { title: "Night Song", artist: "夜の楽団" };
    const youtube = "https://i.ytimg.com/vi/AAAAAAAAAAA/hqdefault.jpg";
    for (const [from, url] of [
      [ENGLISH, youtube],
      [alias, "https://example.com/other.jpg"],
    ] as const) {
      await localize({ from, to: JAPANESE });
      await sql`insert into music_artwork ${sql({
        track_key: buildListenKeys(from).trackKey,
        url,
        expires_at: new Date(NOW.getTime() + 60_000),
      })}`;
    }
    await play({ ...JAPANESE, at: "2026-12-28T00:00:00Z" });
    const read = async (cookie = "") => (await readMusic("", cookie)).body.recent[0];
    expect(await read("music-youtube=1")).not.toHaveProperty("artworkUrl");
    await sql`update music_artwork set expires_at = ${NOW} where track_key = ${buildListenKeys(alias).trackKey}`;
    expect(await read()).not.toHaveProperty("artworkUrl");
    expect(await read()).not.toHaveProperty("video");
    expect((await read("music-youtube=1")).artworkUrl).toBe(youtube);
  });

  it("日本語名にさらに別の対応がある場合、集計キーが異なる画像は補わない", async () => {
    await localize({ from: ENGLISH, to: JAPANESE });
    await localize({ from: JAPANESE, to: { ...JAPANESE, title: "真夜中の歌" } });
    await sql`insert into music_artwork ${sql({
      track_key: buildListenKeys(JAPANESE).trackKey,
      url: "https://example.com/midnight.jpg",
      expires_at: new Date(NOW.getTime() + 60_000),
    })}`;
    await play({ ...ENGLISH, at: "2026-12-28T00:00:00Z" });
    expect((await readMusic()).body.recent[0]).not.toHaveProperty("artworkUrl");
  });

  it("日英を合わせて初めて 10 位に入る曲・作品・アーティストを、絞る前に合算する", async () => {
    await localize({ from: ENGLISH, to: JAPANESE });
    const rivals = Array.from({ length: 10 }, (_, index) => ({
      title: `Rival ${index}`,
      artist: `Rival Band ${index}`,
    }));
    await play(
      { ...JAPANESE, at: "2026-12-27T00:00:00Z" },
      { ...ENGLISH, at: "2026-12-27T00:01:00Z" },
      { ...ENGLISH, at: "2026-12-27T00:02:00Z" },
      ...rivals.flatMap((track, index) =>
        ["00", "01"].map((hour) => ({ ...track, at: `2026-12-28T${hour}:0${index}:00Z` })),
      ),
    );
    const { body } = await readMusic();
    for (const list of [body.topTracks, body.topWorks, body.topArtists]) {
      expect(list).toHaveLength(10);
      expect(list[0]).toMatchObject({ artist: JAPANESE.artist, count: 3 });
      expect(list[1]).toMatchObject({ artist: "Rival Band 9", count: 2 });
    }
  });

  it("未照合の別の曲には、同じアーティストでも日本語名を広げない", async () => {
    const unmatched = { title: "Morning Song", artist: ENGLISH.artist };
    await localize({ from: ENGLISH, to: JAPANESE });
    await play(
      { ...ENGLISH, at: "2026-12-28T00:00:00Z" },
      { ...unmatched, at: "2026-12-28T01:00:00Z" },
    );
    const { body } = await readMusic();
    expect(body.topTracks).toEqual([
      { ...unmatched, count: 1 },
      { ...JAPANESE, count: 1 },
    ]);
    expect(body.topArtists).toEqual([
      { artist: ENGLISH.artist, count: 1 },
      { artist: JAPANESE.artist, count: 1 },
    ]);
  });

  it("画像は元の表記で引き、端末・手動・リリース・検索結果の優先順を保つ", async () => {
    const cachedUrl = "https://example.com/night.jpg";
    const releaseMbid = "11111111-1111-4111-8111-111111111111";
    await localize({ from: ENGLISH, to: JAPANESE });
    await sql`insert into music_artwork ${sql({
      track_key: buildListenKeys(ENGLISH).trackKey,
      url: cachedUrl,
      expires_at: new Date(NOW.getTime() + 60_000),
    })}`;
    const readUrls = async () => {
      const { nowPlaying, recent, topTracks, topWorks } = (await readMusic()).body;
      return [nowPlaying, recent[0], topTracks[0], topWorks[0]].map((track) => {
        expect(track).toMatchObject(JAPANESE);
        return track.artworkUrl;
      });
    };

    await play({ ...ENGLISH, at: "2026-12-28T00:00:00Z" });
    await submit({ type: "playing_now", payload: [listen(ENGLISH)] });
    expect(await readUrls()).toEqual(Array(4).fill(cachedUrl));

    const info = { release_mbid: releaseMbid };
    await play({ ...ENGLISH, at: "2026-12-28T01:00:00Z", info });
    await submit({ type: "playing_now", payload: [listen({ ...ENGLISH, info })] });
    expect(await readUrls()).toEqual(
      Array(4).fill(`https://coverartarchive.org/release/${releaseMbid}/front-250`),
    );

    vi.stubEnv("MUSIC_YOUTUBE_COVERS", JSON.stringify([{ ...ENGLISH, videoId: "AAAAAAAAAAA" }]));
    const manualUrl = "https://i.ytimg.com/vi/AAAAAAAAAAA/hqdefault.jpg";
    expect(await readUrls()).toEqual(Array(4).fill(manualUrl));

    const image = sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } });
    const artworkJpeg = (await image.jpeg().toBuffer()).toString("base64");
    await sendPlayback({ body: JSON.stringify({ ...PLAYBACK, ...ENGLISH, artworkJpeg }) });
    const [playingUrl, ...historyUrls] = await readUrls();
    expect(playingUrl).toMatch(/^\/api\/music\/artwork\//);
    expect(historyUrls).toEqual(Array(3).fill(manualUrl));
  });

  const COVER = { title: "Night Song", artist: "Singer A" };
  const JAPANESE_COVER = { title: "夜の歌", artist: "歌手A" };

  it.each([
    ["英語のカバーと英語の原曲", COVER, ENGLISH],
    ["英語のカバーと日本語の原曲", COVER, JAPANESE],
    ["日本語のカバーと英語の原曲", JAPANESE_COVER, ENGLISH],
    ["日本語のカバーと日本語の原曲", JAPANESE_COVER, JAPANESE],
  ])("%sで登録した対応を日英どちらの記録にも使い、録音は重複して数えない", async (_name, track, original) => {
    await localize({ from: ENGLISH, to: JAPANESE });
    await localize({ from: COVER, to: JAPANESE_COVER });
    await registerWork({ track, original });
    await play(
      { ...ENGLISH, at: "2026-12-28T00:00:00Z" },
      { ...JAPANESE, at: "2026-12-28T00:10:00Z" },
      { ...COVER, at: "2026-12-28T00:20:00Z" },
      { ...JAPANESE_COVER, at: "2026-12-28T00:30:00Z" },
      { ...COVER, at: "2026-12-28T00:40:00Z" },
    );
    const cover = { originalTitle: JAPANESE.title, originalArtist: JAPANESE.artist };
    const { body } = await readMusic();
    expect(body.topWorks).toEqual([{ ...JAPANESE_COVER, cover, count: 5, recordingCount: 2 }]);
    expect(body.topTracks).toEqual([
      { ...JAPANESE_COVER, cover, count: 3 },
      { ...JAPANESE, count: 2 },
    ]);
    expect(body.topArtists).toEqual([
      { artist: JAPANESE_COVER.artist, count: 3 },
      { artist: JAPANESE.artist, count: 2 },
    ]);
    expect(body.recent.map((played: { cover?: unknown }) => played.cover)).toEqual([
      cover,
      cover,
      cover,
      undefined,
      undefined,
    ]);
  });

  it("対応の登録が無ければ、日本語の曲名が同じでも歌手の違う録音は別の作品のままにする", async () => {
    await localize({ from: ENGLISH, to: JAPANESE });
    await localize({ from: COVER, to: JAPANESE_COVER });
    await play(
      { ...ENGLISH, at: "2026-12-28T00:00:00Z" },
      { ...COVER, at: "2026-12-28T01:00:00Z" },
    );
    expect((await readMusic()).body.topWorks).toEqual([
      { ...JAPANESE_COVER, count: 1, recordingCount: 1 },
      { ...JAPANESE, count: 1, recordingCount: 1 },
    ]);
  });

  it("原曲の別表記が日本語名で原曲と同じ曲になっても、カバーを同じ作品に残す", async () => {
    const official = { title: "Night Song (Official)", artist: "Night Band Official" };
    await localize({ from: ENGLISH, to: JAPANESE });
    await registerWork({ track: ENGLISH, original: official, isCover: false });
    await registerWork({ track: COVER, original: JAPANESE });
    await play(
      { ...COVER, at: "2026-12-28T00:00:00Z" },
      { ...official, at: "2026-12-28T00:10:00Z" },
      { ...ENGLISH, at: "2026-12-28T00:20:00Z" },
      { ...JAPANESE, at: "2026-12-28T00:30:00Z" },
    );
    expect((await readMusic()).body.topWorks).toEqual([
      { ...JAPANESE, count: 4, recordingCount: 3 },
    ]);
  });

  it("元の曲名にあるカバーの表記は、日本語名に無くても残す", async () => {
    const labeled = { title: "Night Song (Cover)", artist: "Singer A" };
    await localize({ from: labeled, to: JAPANESE_COVER });
    await play({ ...labeled, at: "2026-12-28T00:00:00Z" });
    expect((await readMusic()).body.recent).toEqual([
      { ...JAPANESE_COVER, cover: null, listenedOn: "2026-12-28" },
    ]);
  });
});
