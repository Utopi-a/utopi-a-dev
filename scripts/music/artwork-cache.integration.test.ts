import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildListenKeys } from "@/features/music/track-identity";

const { scheduled } = vi.hoisted(() => ({ scheduled: [] as (() => Promise<void>)[] }));
// after は Next.js のリクエストの外では使えないので、応答後の処理をテストから動かす
vi.mock("next/server", () => ({
  after: (task: () => Promise<void>) => {
    scheduled.push(task);
  },
}));

const TOKEN = "integration-token";
const NOW = new Date("2026-12-28T03:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const COVER_URL =
  "https://cdn-images.dzcdn.net/images/cover/0123456789abcdef0123456789abcdef/250x250-000000-80-0-0.jpg";
const APPLE_ARTWORK = {
  url: "https://is1-ssl.mzstatic.com/image/thumb/Music/a/b/cover.jpg/100x100bb.jpg",
  itunesUrl: "https://itunes.apple.com/jp/album/night/100?i=200&app=itunes",
};
const RELEASE_MBID = "11111111-1111-4111-8111-111111111111";

const databaseName = `music_artwork_${crypto.randomUUID().replaceAll("-", "")}`;
let admin: ReturnType<typeof postgres> | undefined;
let sql: ReturnType<typeof postgres>;
let databaseCreated = false;
let getDb: typeof import("@/db").getDb | undefined;
let submitListens: typeof import("@/app/api/music/1/submit-listens/route").POST;
let submitPlayback: typeof import("@/app/api/music/1/playback/route").POST;
let getMusic: typeof import("@/app/api/music/route").GET;
let refreshArtwork: typeof import("@/features/music/artwork-cache").refreshArtwork;
let backfillTrackLocalization: typeof import("@/features/music/artwork-cache").backfillTrackLocalization;
const fetchStub = vi.fn<typeof fetch>();
const searchDeezer = vi.fn<(query: string) => Response | Promise<Response>>();

function deezerFound(query: string, artistName = "Example") {
  const song = {
    id: 1,
    title: query.replace(/ Example$/, ""),
    duration: 180,
    artist: { id: 10, name: artistName },
    album: { title: "Album", cover_medium: COVER_URL },
  };
  return Response.json({ total: 1, data: [song] });
}

/** 曲の検索では日本語名、アーティスト検索では Example として返る、同じ ID のアーティスト。 */
function deezerLocalized(query: string) {
  return deezerFound(query, "見本楽団");
}

function deezerMissed() {
  return Response.json({ total: 0, data: [] });
}

async function respondAsProvider(input: Parameters<typeof fetch>[0]) {
  const { host, pathname, searchParams } = new URL(String(input));
  if (host === "api.deezer.com" && pathname === "/search") {
    return searchDeezer(searchParams.get("q") ?? "");
  }
  if (host === "api.deezer.com" && pathname === "/search/artist") {
    return Response.json({ data: [{ id: 10, name: "Example" }] });
  }
  if (host === "itunes.apple.com") return Response.json({ resultCount: 0, results: [] });
  if (host === "snapshot.search.nicovideo.jp") return Response.json({ data: [] });
  if (host === "musicbrainz.org" && pathname === "/ws/2/recording/") {
    return Response.json({ recordings: [], count: 0 });
  }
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
  ({ POST: submitListens } = await import("@/app/api/music/1/submit-listens/route"));
  ({ POST: submitPlayback } = await import("@/app/api/music/1/playback/route"));
  ({ GET: getMusic } = await import("@/app/api/music/route"));
  ({ refreshArtwork, backfillTrackLocalization } = await import("@/features/music/artwork-cache"));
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
  vi.stubEnv("MUSIC_ARTWORK_LOOKUP", "true");
  vi.stubEnv("MUSIC_YOUTUBE_COVERS", "");
  vi.stubEnv("YOUTUBE_API_KEY", "");
  vi.stubEnv("MUSIC_ITUNES_LOOKUP", "");
  fetchStub.mockReset().mockImplementation(respondAsProvider);
  vi.stubGlobal("fetch", fetchStub);
  searchDeezer.mockReset().mockImplementation(deezerFound);
  scheduled.length = 0;
  await sql`truncate music_listen, music_now_playing, music_track_work, music_artwork, music_track_localization`;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type ListenInput = { at?: string; title?: string; info?: Record<string, unknown> };

function listen({ at, title = "夜の歌", info }: ListenInput = {}) {
  return {
    ...(at ? { listened_at: Date.parse(at) / 1000 } : {}),
    track_metadata: {
      artist_name: "Example",
      track_name: title,
      release_name: "Private Album",
      additional_info: info ?? null,
    },
  };
}

async function submit({
  type,
  payload,
  token = TOKEN,
}: {
  type: string;
  payload: unknown;
  token?: string;
}) {
  const response = await submitListens(
    new Request("http://localhost/api/music/1/submit-listens", {
      method: "POST",
      headers: { Authorization: `token ${token}` },
      body: JSON.stringify({ listen_type: type, payload }),
    }),
  );
  return response.status;
}

async function runScheduled() {
  for (const task of scheduled.splice(0)) await task();
}

async function play(input?: ListenInput) {
  expect(await submit({ type: "playing_now", payload: [listen(input)] })).toBe(200);
  await runScheduled();
}

async function sendPlayback({
  title = "夜の歌",
  positionMs = 0,
  artworkJpeg,
}: {
  title?: string;
  positionMs?: number;
  artworkJpeg?: string;
} = {}) {
  const response = await submitPlayback(
    new Request("http://localhost/api/music/1/playback", {
      method: "POST",
      headers: { Authorization: `token ${TOKEN}` },
      body: JSON.stringify({
        title,
        artist: "Example",
        durationMs: 180_000,
        positionMs,
        speed: 1,
        artworkJpeg,
      }),
    }),
  );
  expect(response.status).toBe(200);
  return response.headers.get("x-music-artwork");
}

/** Drizzle が DB へ送る SQL を、実行は止めずに数える。 */
function spyOnQueries() {
  if (!getDb) throw new Error("database is not ready");
  return vi.spyOn(getDb().$client, "unsafe");
}

async function readMusic() {
  return (await getMusic(new Request("http://localhost/api/music?period=all"))).json();
}

function track(title: string) {
  return { title, artist: "Example", durationMs: null, releaseMbid: null };
}

function timedTrack(title: string) {
  return { ...track(title), durationMs: 180_000 };
}

async function readLocalizations() {
  return [...(await sql`select * from music_track_localization order by title`)];
}

function localizedRow(title: string) {
  const localized = buildListenKeys({ title, artist: "見本楽団" });
  return {
    track_key: buildListenKeys({ title, artist: "Example" }).trackKey,
    localized_track_key: localized.trackKey,
    localized_artist_key: localized.artistKey,
    title,
    artist: "見本楽団",
    deezer_track_id: "1",
    deezer_artist_id: "10",
  };
}

it("保存と応答の後に検索し、見つけた画像をすべての曲の表示に出す", async () => {
  const title = "[MV] 夜の歌 / Example";
  const info = { duration_ms: 180_000, media_player: "Private Player" };
  expect(
    await submit({
      type: "single",
      payload: [listen({ at: "2026-12-28T02:00:00Z", title, info })],
    }),
  ).toBe(200);
  expect((await readMusic()).recent[0]).not.toHaveProperty("artworkUrl");
  expect(fetchStub).not.toHaveBeenCalled();

  await runScheduled();
  await play({ title, info });
  expect(searchDeezer.mock.calls).toEqual([["夜の歌 Example"]]);
  const body = await readMusic();
  for (const shown of [body.nowPlaying, body.recent[0], body.topTracks[0], body.topWorks[0]]) {
    expect(shown.artworkUrl).toBe(COVER_URL);
  }
  expect(fetchStub).toHaveBeenCalledTimes(1);
});

it.each([
  ["見つかった", deezerFound, COVER_URL],
  ["見つからない", deezerMissed, undefined],
])("再生状態が繰り返し届いても、画像が%s曲の検索は 1 回だけにする", async (_name, respond, url) => {
  searchDeezer.mockImplementation(respond);
  const queries = spyOnQueries();
  for (let sent = 0; sent < 5; sent += 1) {
    vi.setSystemTime(NOW.getTime() + sent * 30_000);
    queries.mockClear();
    await sendPlayback({ positionMs: sent * 30_000 });
    expect(scheduled).toHaveLength(sent === 0 ? 1 : 0);
    await runScheduled();
    // 初回は保存・確認・検索権の取得・結果の保存、以後は保存だけ
    expect(queries).toHaveBeenCalledTimes(sent === 0 ? 4 : 1);
  }
  expect(searchDeezer).toHaveBeenCalledTimes(1);
  expect((await readMusic()).nowPlaying).toMatchObject({ playback: { positionMs: 120_000 } });
  expect((await readMusic()).nowPlaying.artworkUrl).toBe(url);
});

it("端末の画像があっても検索は続けて履歴に使い、画像は検索先にも検索結果にも渡さない", async () => {
  const jpeg = await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } })
    .jpeg()
    .toBuffer();
  const artworkJpeg = jpeg.toString("base64");
  await submit({ type: "single", payload: [listen({ at: "2026-12-28T02:00:00Z" })] });
  scheduled.length = 0;
  await sendPlayback({ artworkJpeg });
  await runScheduled();
  expect(searchDeezer.mock.calls).toEqual([["夜の歌 Example"]]);
  expect(JSON.stringify(fetchStub.mock.calls)).not.toContain(artworkJpeg.slice(0, 40));
  expect([...(await sql`select url from music_artwork`)]).toEqual([{ url: COVER_URL }]);

  const withPhoneArtwork = await readMusic();
  expect(withPhoneArtwork.nowPlaying.artworkUrl).toMatch(/^\/api\/music\/artwork\//);
  for (const [shown] of [withPhoneArtwork.recent, withPhoneArtwork.topTracks]) {
    expect(shown.artworkUrl).toBe(COVER_URL);
  }

  await sendPlayback();
  expect((await readMusic()).nowPlaying.artworkUrl).toBe(COVER_URL);
});

it("検索結果の画像があっても、端末の画像が残らなければ、SQL を増やさず missing を返す", async () => {
  await sendPlayback();
  await runScheduled();
  const queries = spyOnQueries();
  expect(await sendPlayback({ artworkJpeg: "keep" })).toBe("missing");
  expect(queries).toHaveBeenCalledTimes(1);
  expect(scheduled).toHaveLength(0);
  expect((await readMusic()).nowPlaying.artworkUrl).toBe(COVER_URL);
});

it("画像の保存先だけが使えなくても、端末の画像と再生状態を保存し、keep で引き継ぐ", async () => {
  const jpeg = await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } })
    .jpeg()
    .toBuffer();
  await sql`alter table music_artwork rename to music_artwork_unavailable`;
  try {
    expect(await sendPlayback({ artworkJpeg: "keep" })).toBe("missing");
    expect(await sendPlayback({ artworkJpeg: jpeg.toString("base64") })).toBeNull();
    expect(await sendPlayback({ positionMs: 30_000, artworkJpeg: "keep" })).toBeNull();
  } finally {
    await sql`alter table music_artwork_unavailable rename to music_artwork`;
  }
  expect((await readMusic()).nowPlaying).toMatchObject({
    artworkUrl: expect.stringMatching(/^\/api\/music\/artwork\//),
    playback: { positionMs: 30_000 },
  });
});

it("検索中の曲の再生状態では応答後の処理を予約せず、期限が来たら予約する", async () => {
  const { trackKey } = buildListenKeys({ title: "夜の歌", artist: "Example" });
  const expiresAt = new Date(NOW.getTime() + 2 * MINUTE);
  await sql`insert into music_artwork (track_key, url, expires_at) values (${trackKey}, null, ${expiresAt})`;

  vi.setSystemTime(expiresAt.getTime() - 1);
  await sendPlayback();
  expect(scheduled).toHaveLength(0);
  await sendPlayback({ title: "朝の歌" });
  expect(scheduled.splice(0)).toHaveLength(1);

  vi.setSystemTime(expiresAt);
  await sendPlayback();
  expect(scheduled).toHaveLength(1);
  await runScheduled();
  expect(searchDeezer.mock.calls).toEqual([["夜の歌 Example"]]);
});

it.each([
  ["非公開", "MUSIC_PUBLIC", "false"],
  ["検索が無効", "MUSIC_ARTWORK_LOOKUP", "false"],
  [
    "画像を手で指定済み",
    "MUSIC_YOUTUBE_COVERS",
    JSON.stringify([{ artist: "Example", title: "夜の歌", videoId: "AAAAAAAAAAA" }]),
  ],
])("%sなら、再生状態の受信で画像の保存先を使わない", async (_name, key, value) => {
  vi.stubEnv(key, value);
  const queries = spyOnQueries();
  await sendPlayback();
  await runScheduled();
  expect(queries).toHaveBeenCalledTimes(1);
  expect(queries.mock.calls[0]?.[0]).not.toContain("music_artwork");
  expect(fetchStub).not.toHaveBeenCalled();
});

it("どの検索先にも、アルバム名・再生アプリ・曲の長さ・トークンを送らない", async () => {
  searchDeezer.mockImplementation(deezerMissed);
  await play({ info: { duration_ms: 180_000, media_player: "Private Player" } });
  const requests = fetchStub.mock.calls.map(([url, init]) => ({
    url: decodeURIComponent(String(url)),
    headers: init?.headers,
    body: init?.body,
  }));
  expect(requests.map(({ url }) => new URL(url).host)).toEqual([
    "api.deezer.com",
    "snapshot.search.nicovideo.jp",
    "musicbrainz.org",
  ]);
  expect(JSON.stringify(requests)).not.toMatch(/Private|180|integration-token/);
});

it("手で指定した画像、リリースの画像、検索した画像の順に優先する", async () => {
  await play();
  expect((await readMusic()).nowPlaying.artworkUrl).toBe(COVER_URL);

  await play({ info: { release_mbid: RELEASE_MBID } });
  expect((await readMusic()).nowPlaying.artworkUrl).toBe(
    `https://coverartarchive.org/release/${RELEASE_MBID}/front-250`,
  );

  vi.stubEnv(
    "MUSIC_YOUTUBE_COVERS",
    JSON.stringify([{ artist: "Example", title: "夜の歌", videoId: "AAAAAAAAAAA" }]),
  );
  expect((await readMusic()).nowPlaying.artworkUrl).toBe(
    "https://i.ytimg.com/vi/AAAAAAAAAAA/hqdefault.jpg",
  );
});

it("画像が指定済みの曲は検索しない", async () => {
  vi.stubEnv(
    "MUSIC_YOUTUBE_COVERS",
    JSON.stringify([{ artist: "Example", title: "夜の歌", videoId: "AAAAAAAAAAA" }]),
  );
  await play();
  await play({ title: "朝の歌", info: { release_mbid: RELEASE_MBID } });
  expect(fetchStub).not.toHaveBeenCalled();
});

it.each([
  ["MUSIC_PUBLIC", "false"],
  ["MUSIC_ARTWORK_LOOKUP", "false"],
  ["MUSIC_ARTWORK_LOOKUP", ""],
])("%s が %j なら、受信でも一括処理でも検索しない", async (name, value) => {
  vi.stubEnv(name, value);
  await play();
  expect(await refreshArtwork({ tracks: [track("夜の歌")] })).toEqual({
    found: 0,
    missed: 0,
    failed: 0,
  });
  expect(fetchStub).not.toHaveBeenCalled();
});

it("認証・検証・保存のどれかに失敗した受信では検索しない", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await submit({ type: "playing_now", payload: [listen()], token: "wrong" })).toBe(401);
  expect(await submit({ type: "playing_now", payload: [listen({ title: "" })] })).toBe(400);
  await sql`alter table music_now_playing rename to music_now_playing_hidden`;
  try {
    expect(await submit({ type: "playing_now", payload: [listen()] })).toBe(503);
  } finally {
    await sql`alter table music_now_playing_hidden rename to music_now_playing`;
  }
  await runScheduled();
  expect(fetchStub).not.toHaveBeenCalled();
});

it("import では重複を除いて 1 回に 3 曲まで検索し、続けて呼ぶと残りへ進む", async () => {
  const titles = ["曲1", "曲1", "曲2", "曲3", "曲4", "曲5"];
  const payload = titles.map((title, index) =>
    listen({ at: `2026-12-28T0${index % 3}:0${index}:00Z`, title }),
  );
  expect(await submit({ type: "import", payload })).toBe(200);
  await runScheduled();
  expect(searchDeezer).toHaveBeenCalledTimes(3);

  const tracks = titles.map(track);
  expect(await refreshArtwork({ tracks })).toEqual({ found: 2, missed: 0, failed: 0 });
  expect(await refreshArtwork({ tracks })).toEqual({ found: 0, missed: 0, failed: 0 });
  expect(searchDeezer.mock.calls.map(([query]) => query).sort()).toEqual([
    "曲1 Example",
    "曲2 Example",
    "曲3 Example",
    "曲4 Example",
    "曲5 Example",
  ]);
});

it("同じ曲を同時に処理しても、検索は 1 回だけにする", async () => {
  const results = await Promise.all(
    Array.from({ length: 8 }, () => refreshArtwork({ tracks: [track("夜の歌")] })),
  );
  expect(searchDeezer).toHaveBeenCalledTimes(1);
  expect(results.reduce((total, { found }) => total + found, 0)).toBe(1);
});

it.each([
  ["見つかった画像", deezerFound, 30 * DAY],
  ["見つからない結果", deezerMissed, 12 * HOUR],
  ["検索の失敗", () => new Response("夜の歌", { status: 503 }), 10 * MINUTE],
])("%s は期限まで検索し直さず、過ぎたら検索し直す", async (_name, respond, keepMs) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  searchDeezer.mockImplementation(respond);
  const track = { info: { duration_ms: 180_000 } };
  await play(track);
  vi.setSystemTime(NOW.getTime() + keepMs - 1);
  await play(track);
  expect(searchDeezer).toHaveBeenCalledTimes(1);

  vi.setSystemTime(NOW.getTime() + keepMs);
  expect(await submit({ type: "playing_now", payload: [listen(track)] })).toBe(200);
  expect((await readMusic()).nowPlaying).not.toHaveProperty("artworkUrl");
  await runScheduled();
  expect(searchDeezer).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(log.mock.calls)).not.toContain("夜の歌");
});

it("Deezer の画像は検索障害時には残し、再検索が該当なしで完了したときに外す", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const tracks = [timedTrack("夜の歌")];
  await refreshArtwork({ tracks });
  vi.setSystemTime(NOW.getTime() + 30 * DAY);
  searchDeezer.mockImplementation(() => new Response(null, { status: 503 }));
  expect(await refreshArtwork({ tracks })).toEqual({ found: 0, missed: 0, failed: 1 });
  expect([...(await sql`select url, expires_at from music_artwork`)]).toEqual([
    { url: COVER_URL, expires_at: new Date(NOW.getTime() + 30 * DAY + 10 * MINUTE) },
  ]);
  vi.setSystemTime(NOW.getTime() + 30 * DAY + 10 * MINUTE);
  searchDeezer.mockImplementation(deezerMissed);
  expect(await refreshArtwork({ tracks })).toEqual({ found: 0, missed: 1, failed: 0 });
  expect([...(await sql`select url from music_artwork`)]).toEqual([{ url: null }]);
});

it("止まった検索は 2 分後に引き継ぎ、遅れて届いた古い結果で上書きしない", async () => {
  let finishFirst: (response: Response) => void = () => {};
  searchDeezer.mockReturnValueOnce(
    new Promise((resolve) => {
      finishFirst = resolve;
    }),
  );
  const first = refreshArtwork({ tracks: [track("夜の歌")] });
  await vi.waitFor(() => expect(searchDeezer).toHaveBeenCalledTimes(1));

  // waitFor は偽の時計も進めるので、NOW からではなく現在の時刻から数える
  vi.setSystemTime(Date.now() + 2 * MINUTE);
  await play();
  finishFirst(deezerMissed());
  await first;
  expect((await readMusic()).nowPlaying.artworkUrl).toBe(COVER_URL);
});

it.each([
  ["曲の始まり", () => play()],
  ["再生状態", () => sendPlayback().then(runScheduled)],
])("画像の保存先が使えなくても%sの受信は成功し、曲名をログに出さない", async (_name, receive) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await sql`alter table music_artwork rename to music_artwork_hidden`;
  try {
    await receive();
  } finally {
    await sql`alter table music_artwork_hidden rename to music_artwork`;
  }
  expect((await readMusic()).nowPlaying.title).toBe("夜の歌");
  expect(log).toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain("夜の歌");
});

function enableStore() {
  vi.stubEnv("MUSIC_ITUNES_LOOKUP", "true");
  searchDeezer.mockImplementation(deezerMissed);
  fetchStub.mockImplementation(async (input) => {
    if (new URL(String(input)).host !== "itunes.apple.com") return respondAsProvider(input);
    return Response.json({
      results: [
        {
          kind: "song",
          trackId: 200,
          artistId: 1,
          collectionId: 100,
          artistName: "Example",
          trackName: "夜の歌",
          collectionName: "Album",
          trackTimeMillis: 180000,
          trackPrice: 255,
          currency: "JPY",
          artworkUrl100: APPLE_ARTWORK.url,
          trackViewUrl: "https://music.apple.com/jp/album/night/100?i=200",
        },
      ],
    });
  });
}

it("Apple の画像と購入リンクを組で保存し、すべての曲の表示に出す", async () => {
  enableStore();
  expect(
    await submit({
      type: "single",
      payload: [listen({ at: "2026-12-28T02:00:00Z", info: { duration_ms: 180_000 } })],
    }),
  ).toBe(200);
  await runScheduled();
  await play();
  expect([...(await sql`select url, itunes_url, expires_at from music_artwork`)]).toEqual([
    {
      url: APPLE_ARTWORK.url,
      itunes_url: APPLE_ARTWORK.itunesUrl,
      expires_at: new Date(NOW.getTime() + 30 * DAY),
    },
  ]);
  const body = await readMusic();
  for (const shown of [body.nowPlaying, body.recent[0], body.topTracks[0], body.topWorks[0]]) {
    expect(shown).toMatchObject({
      artworkUrl: APPLE_ARTWORK.url,
      itunesUrl: APPLE_ARTWORK.itunesUrl,
    });
  }
});

it.each([
  ["別の配信元の画像が見つかった", deezerFound, COVER_URL],
  ["画像が見つからない", deezerMissed, null],
  ["検索に失敗した", () => new Response(null, { status: 503 }), null],
])("期限後の検索で%sときは、Apple の画像と購入リンクをどちらも残さない", async (_name, respond, url) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  enableStore();
  await play({ info: { duration_ms: 180_000 } });
  vi.stubEnv("MUSIC_ITUNES_LOOKUP", "");
  vi.setSystemTime(NOW.getTime() + 30 * DAY);
  searchDeezer.mockImplementation(respond);
  await play();
  expect([...(await sql`select url, itunes_url from music_artwork`)]).toEqual([
    { url, itunes_url: null },
  ]);
  const { nowPlaying } = await readMusic();
  expect(nowPlaying.artworkUrl).toBe(url ?? undefined);
  expect(nowPlaying).not.toHaveProperty("itunesUrl");
});

it("期限後の検索を始めた時点で、前の画像と購入リンクを一緒に消す", async () => {
  enableStore();
  await refreshArtwork({ tracks: [timedTrack("夜の歌")] });
  vi.setSystemTime(NOW.getTime() + 30 * DAY);
  let duringLookup: unknown[] = [];
  searchDeezer.mockImplementation(async (query) => {
    duringLookup = [...(await sql`select url, itunes_url from music_artwork`)];
    return deezerFound(query);
  });
  await refreshArtwork({ tracks: [track("夜の歌")] });
  expect(duringLookup).toEqual([{ url: null, itunes_url: null }]);
});

it("保存する行は曲のハッシュと画像と購入リンクと期限だけにする", async () => {
  await play();
  const rows = await sql`select * from music_artwork`;
  expect([...rows]).toEqual([
    {
      track_key: buildListenKeys({ title: "夜の歌", artist: "Example" }).trackKey,
      url: COVER_URL,
      itunes_url: null,
      expires_at: new Date(NOW.getTime() + 30 * DAY),
    },
  ]);
});

it("Topic の有無をまたいで同じ画像を使い、元の表記を残して再生回数をまとめる", async () => {
  const first = listen({ at: "2026-12-28T01:00:00Z", title: "】夜の歌／Example" });
  first.track_metadata.artist_name = "Example  - Topic";
  const current = listen();
  current.track_metadata.artist_name = "Example - Topic";
  expect(await submit({ type: "single", payload: [first] })).toBe(200);
  await runScheduled();
  expect(searchDeezer.mock.calls).toEqual([["夜の歌 Example"]]);
  expect(await submit({ type: "single", payload: [listen({ at: "2026-12-28T02:00:00Z" })] })).toBe(
    200,
  );
  expect(await submit({ type: "playing_now", payload: [current] })).toBe(200);
  await runScheduled();
  expect(searchDeezer).toHaveBeenCalledTimes(1);
  const body = await readMusic();
  const shown = { title: "夜の歌", artist: "Example", artworkUrl: COVER_URL };
  expect(body.nowPlaying).toMatchObject(shown);
  expect(body.recent).toHaveLength(2);
  for (const row of body.recent) expect(row).toMatchObject(shown);
  expect(body.topTracks).toEqual([{ ...shown, count: 2 }]);
  expect(body.topWorks).toEqual([{ ...shown, count: 2, recordingCount: 1 }]);
  expect(body.topArtists).toEqual([{ artist: "Example", count: 2 }]);
  const [raw] = await sql`select title, artist from music_listen order by listened_at limit 1`;
  expect(raw).toEqual({ title: "】夜の歌／Example", artist: "Example  - Topic" });
});

it("再生した曲の日本語名を元のキーに対応づけて保存し、履歴を変えず、期限内は検索し直さない", async () => {
  searchDeezer.mockImplementation(deezerLocalized);
  const info = { duration_ms: 180_000 };
  const payload = [listen({ at: "2026-12-28T02:00:00Z", info })];
  expect(await submit({ type: "single", payload })).toBe(200);
  await runScheduled();
  expect(await readLocalizations()).toEqual([localizedRow("夜の歌")]);
  expect([...(await sql`select title, artist, track_key from music_listen`)]).toEqual([
    { title: "夜の歌", artist: "Example", track_key: localizedRow("夜の歌").track_key },
  ]);

  fetchStub.mockClear();
  await play({ info });
  expect(fetchStub).not.toHaveBeenCalled();
});

it.each([
  ["日本語名が分からない", deezerFound],
  ["曲が見つからない", deezerMissed],
  ["検索に失敗した", () => new Response(null, { status: 503 })],
])("画像の期限後の検索で%sときも、登録済みの日本語名を残す", async (_name, respond) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  searchDeezer.mockImplementation(deezerLocalized);
  await refreshArtwork({ tracks: [timedTrack("夜の歌")] });

  vi.setSystemTime(NOW.getTime() + 30 * DAY);
  searchDeezer.mockClear().mockImplementation(respond);
  await refreshArtwork({ tracks: [timedTrack("夜の歌")] });
  expect(searchDeezer).toHaveBeenCalled();
  expect(await readLocalizations()).toEqual([localizedRow("夜の歌")]);
});

it("別の処理に引き継がれた検索が遅れて終わっても、日本語名を保存しない", async () => {
  let finishFirst: (response: Response) => void = () => {};
  searchDeezer.mockReturnValueOnce(
    new Promise((resolve) => {
      finishFirst = resolve;
    }),
  );
  const first = refreshArtwork({ tracks: [timedTrack("夜の歌")] });
  await vi.waitFor(() => expect(searchDeezer).toHaveBeenCalledTimes(1));

  vi.setSystemTime(Date.now() + 2 * MINUTE);
  await refreshArtwork({ tracks: [timedTrack("夜の歌")] });
  finishFirst(deezerLocalized("夜の歌 Example"));
  await first;
  expect(await readLocalizations()).toEqual([]);
});

it("日本語名を保存できなければ画像も確定せず、2 分後の検索で両方を保存する", async () => {
  searchDeezer.mockImplementation(deezerLocalized);
  const tracks = [timedTrack("夜の歌")];
  await sql`alter table music_track_localization rename to music_track_localization_hidden`;
  try {
    await expect(refreshArtwork({ tracks })).rejects.toThrow();
  } finally {
    await sql`alter table music_track_localization_hidden rename to music_track_localization`;
  }
  expect([...(await sql`select url from music_artwork`)]).toEqual([{ url: null }]);

  vi.setSystemTime(NOW.getTime() + 2 * MINUTE);
  expect(await refreshArtwork({ tracks })).toEqual({ found: 1, missed: 0, failed: 0 });
  expect([...(await sql`select url from music_artwork`)]).toEqual([{ url: COVER_URL }]);
  expect(await readLocalizations()).toEqual([localizedRow("夜の歌")]);
});

it("一括照合は画像の期限内でも照合し、日本語名だけを保存して、登録済みの曲は送らない", async () => {
  const tracks = [timedTrack("夜の歌")];
  await refreshArtwork({ tracks });
  const artwork = [...(await sql`select * from music_artwork`)];
  expect(artwork).toHaveLength(1);
  expect(await readLocalizations()).toEqual([]);

  searchDeezer.mockImplementation(deezerLocalized);
  expect(
    await backfillTrackLocalization({ tracks: [...tracks, ...tracks, timedTrack("朝の歌")] }),
  ).toEqual({ localized: 2, missed: 0, failed: 0, skipped: 0 });
  expect(await readLocalizations()).toEqual(
    expect.arrayContaining([localizedRow("夜の歌"), localizedRow("朝の歌")]),
  );
  expect([...(await sql`select * from music_artwork`)]).toEqual(artwork);

  fetchStub.mockClear();
  expect(await backfillTrackLocalization({ tracks })).toEqual({
    localized: 0,
    missed: 0,
    failed: 0,
    skipped: 1,
  });
  expect(fetchStub).not.toHaveBeenCalled();
});

it("一括照合は途中の曲に失敗しても残りへ進み、結果ごとの曲数を返す", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  searchDeezer.mockImplementation((query) => {
    if (query.startsWith("壊れた歌")) return new Response(null, { status: 503 });
    if (query.startsWith("無い歌")) return deezerMissed();
    return deezerLocalized(query);
  });
  const tracks = ["壊れた歌", "無い歌", "夜の歌"].map(timedTrack);
  expect(await backfillTrackLocalization({ tracks })).toEqual({
    localized: 1,
    missed: 1,
    failed: 1,
    skipped: 0,
  });
  expect(await readLocalizations()).toEqual([localizedRow("夜の歌")]);
  expect([...(await sql`select * from music_artwork`)]).toEqual([]);
  expect(
    fetchStub.mock.calls.every(([url]) => new URL(String(url)).hostname === "api.deezer.com"),
  ).toBe(true);
  expect(JSON.stringify(log.mock.calls)).not.toContain("壊れた歌");
});

it.each([
  "MUSIC_PUBLIC",
  "MUSIC_ARTWORK_LOOKUP",
])("%s が無効なら、一括照合でも曲名を送らない", async (name) => {
  vi.stubEnv(name, "false");
  searchDeezer.mockImplementation(deezerLocalized);
  expect(await backfillTrackLocalization({ tracks: [timedTrack("夜の歌")] })).toEqual({
    localized: 0,
    missed: 0,
    failed: 0,
    skipped: 0,
  });
  expect(fetchStub).not.toHaveBeenCalled();
  expect(await readLocalizations()).toEqual([]);
});
