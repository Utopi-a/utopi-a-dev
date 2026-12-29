import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { lookupArtwork } from "@/features/music/artwork-lookup";

const track = { title: "Paper Comet", artist: "Test Singer", durationMs: 200_400 };
const cover = (digit: string) =>
  `https://cdn-images.dzcdn.net/images/cover/${digit.repeat(32)}/250x250-000000-80-0-0.jpg`;

function song({
  id = 1,
  title = track.title,
  version = "",
  duration = 200,
  artistId = 10,
  artist = track.artist,
  album = "First Album",
  image = cover("a"),
}: {
  id?: number;
  title?: string;
  version?: string;
  duration?: number;
  artistId?: number;
  artist?: string;
  album?: string;
  image?: string | null;
} = {}) {
  return {
    id,
    title,
    title_version: version,
    duration,
    artist: { id: artistId, name: artist },
    album: { title: album, cover_medium: image },
  };
}

const songs = (...data: ReturnType<typeof song>[]) => ({ total: data.length, data });
const video = ({ id = "abcdefghijk", title = track.title, author = track.artist } = {}) => ({
  id: { videoId: id },
  snippet: { title, channelTitle: author },
});

const NICO = "snapshot.search.nicovideo.jp/api/v2/snapshot/video/contents/search?Paper Comet";
const MUSICBRAINZ = "musicbrainz.org/ws/2/recording/";
const requests: { url: URL; init: RequestInit | undefined }[] = [];

/** 送信先と検索語ごとに応答を決める。用意していない送信は失敗させる。 */
function respondWith(replies: Record<string, unknown>) {
  vi.stubGlobal("fetch", async (input: URL, init?: RequestInit) => {
    const url = new URL(input);
    requests.push({ url, init });
    const query = url.searchParams.get("q") ?? url.searchParams.get("query");
    const reply = replies[`${url.host}${url.pathname}?${query}`];
    if (reply === undefined && url.hostname === "snapshot.search.nicovideo.jp")
      return Response.json({ data: [] });
    if (reply === undefined && `${url.host}${url.pathname}` === MUSICBRAINZ)
      return Response.json({ recordings: [], count: 0 });
    if (reply instanceof Error) throw reply;
    if (reply instanceof Response) return reply;
    if (reply === undefined) throw new Error(`unexpected request: ${url}`);
    return Response.json(reply);
  });
}

const COMBINED = "api.deezer.com/search?Paper Comet Test Singer";
const ARTIST_ONLY = "api.deezer.com/search/artist?Test Singer";
const YOUTUBE = "www.googleapis.com/youtube/v3/search?Paper Comet Test Singer";

// MusicBrainz への送信間隔はテストをまたいで数えるので、時計を巻き戻さず待ち時間だけを飛ばす
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.setTimerTickMode("nextTimerAsync");
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  requests.length = 0;
  vi.stubEnv("YOUTUBE_API_KEY", "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("曲名とアーティスト名が一致した曲の画像を返し、その 2 つだけを送る", async () => {
  respondWith({ [COMBINED]: songs(song({ title: "ＰＡＰＥＲ  comet" })) });

  expect(await lookupArtwork(track)).toBe(cover("a"));
  expect(requests.map(({ url }) => url.href)).toEqual([
    "https://api.deezer.com/search?q=Paper+Comet+Test+Singer&limit=10",
  ]);
  expect(requests.some(({ url }) => url.hostname === "snapshot.search.nicovideo.jp")).toBe(false);
});

test("同じ録音が複数の作品にあれば、検索で上位の作品の画像を返す", async () => {
  respondWith({ [COMBINED]: songs(song(), song({ id: 2, image: cover("b") })) });
  expect(await lookupArtwork(track)).toBe(cover("a"));
});

test("再生時間が分からず画像が複数あれば選ばない", async () => {
  respondWith({ [COMBINED]: songs(song(), song({ id: 2, image: cover("b") })) });
  expect(await lookupArtwork({ ...track, durationMs: null })).toBeNull();
});

test("再生時間が分からなくても画像が 1 つに決まれば返す", async () => {
  respondWith({ [COMBINED]: songs(song(), song({ id: 2 })) });
  expect(await lookupArtwork({ ...track, durationMs: null })).toBe(cover("a"));
});

test.each([
  ["検索結果なし", songs()],
  ["同名の別アーティストが並ぶ", songs(song(), song({ id: 2, artistId: 11 }))],
  ["別の曲名", songs(song({ title: "Paper Comet 2" }))],
  ["別のアーティスト", songs(song({ artist: "Other Singer" }), song({ artist: "Someone" }))],
  ["再生時間が 3 秒を超えて違う", songs(song({ duration: 204 }))],
  ["ライブ版", songs(song({ title: "Paper Comet (Live)", version: "(Live)" }))],
  ["曲名に出ないリミックス", songs(song({ version: "Night Remix" }))],
  ["ライブ盤の収録曲", songs(song({ album: "Live in Tokyo" }))],
  ["カバー", songs(song({ title: "ペーパーコメット（カバー）" }))],
])("%sなら null を返す", async (_name, reply) => {
  respondWith({ [COMBINED]: reply });
  expect(await lookupArtwork(track)).toBeNull();
});

test("ライブ版を再生したときは、ライブ版の画像だけを使う", async () => {
  respondWith({
    "api.deezer.com/search?Paper Comet (Live) Test Singer": songs(
      song(),
      song({ id: 2, title: "Paper Comet (Live)", album: "Live in Tokyo", image: cover("b") }),
    ),
  });
  expect(await lookupArtwork({ ...track, title: "Paper Comet (Live)" })).toBe(cover("b"));
});

test.each([
  null,
  "",
  cover("0"),
  "https://cdn-images.dzcdn.net/images/cover/d41d8cd98f00b204e9800998ecf8427e/250x250-000000-80-0-0.jpg",
  cover("a").replace("https:", "http:"),
  cover("a").replace("dzcdn.net", "dzcdn.net.example.com"),
  cover("a").replace("dzcdn.net", "dzcdn.net:8443"),
  cover("a").replace("https://", "https://user:pass@"),
  `${cover("a")}?size=1`,
])("許可した形でない画像 %s は返さない", async (image) => {
  respondWith({ [COMBINED]: songs(song({ image })) });
  expect(await lookupArtwork(track)).toBeNull();
});

const localized = song({ id: 7, title: "紙の彗星", artist: "試験歌手" });

test("曲名だけが翻訳された唯一の結果は、アーティスト名の一致で認める", async () => {
  respondWith({ [COMBINED]: songs(song({ title: "紙の彗星" })) });
  expect(await lookupArtwork(track)).toBe(cover("a"));
});

test("名義も翻訳されていれば、アーティスト検索の同じ ID と名前で認める", async () => {
  respondWith({
    [COMBINED]: songs(localized),
    [ARTIST_ONLY]: { data: [{ id: 10, name: "test singer" }] },
  });
  expect(await lookupArtwork(track)).toBe(cover("a"));
});

test.each([
  ["ID が違う", songs(localized), [{ id: 11, name: "Test Singer" }]],
  ["アーティストの ID だけが同じ", songs(localized), [{ id: 10, name: "Other Singer" }]],
  [
    "再生時間が 1 秒を超えて違う",
    songs({ ...localized, duration: 202 }),
    [{ id: 10, name: "Test Singer" }],
  ],
  ["結果が 2 件以上ある", { total: 2, data: [localized] }, [{ id: 10, name: "Test Singer" }]],
])("翻訳された結果でも%sなら null を返す", async (_name, combined, artists) => {
  respondWith({ [COMBINED]: combined, [ARTIST_ONLY]: { data: artists } });
  expect(await lookupArtwork(track)).toBeNull();
});

test("翻訳された結果は、再生時間が分からなければ認めない", async () => {
  respondWith({ [COMBINED]: songs(song({ title: "紙の彗星" })) });
  expect(await lookupArtwork({ ...track, durationMs: null })).toBeNull();
});

test.each([
  ["通信の失敗", new TypeError("network down")],
  ["HTTP エラー", new Response("busy", { status: 503 })],
  ["JSON でない応答", new Response("<html>")],
  ["HTTP 200 の利用上限エラー", { error: { type: "Exception", message: "Quota", code: 4 } }],
])("Deezer の%sは「画像なし」にせず例外にする", async (_name, reply) => {
  respondWith({ [COMBINED]: reply });
  await expect(lookupArtwork(track)).rejects.toThrow("Deezer search failed");
});

test("Deezer に無ければニコニコの画像を使い、YouTube には送らない", async () => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  const thumbnailUrl = "https://nicovideo.cdn.nimg.jp/thumbnails/123/123.456";
  respondWith({
    [COMBINED]: songs(),
    [NICO]: {
      data: [{ contentId: "sm123", title: track.title, lengthSeconds: 200, thumbnailUrl }],
    },
    "ext.nicovideo.jp/api/getthumbinfo/sm123?null": new Response(
      `<nicovideo_thumb_response status="ok"><user_nickname>Test Singer</user_nickname></nicovideo_thumb_response>`,
    ),
  });
  expect(await lookupArtwork(track)).toBe(thumbnailUrl);
  expect(requests.map(({ url }) => url.host)).toEqual([
    "api.deezer.com",
    "snapshot.search.nicovideo.jp",
    "ext.nicovideo.jp",
  ]);
});

test("Deezer とニコニコが障害でも、次の検索先で見つかれば画像を返す", async () => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({
    [NICO]: new Error("Nico search failed"),
    [COMBINED]: new TypeError("network down"),
    [YOUTUBE]: { items: [video()] },
  });
  expect(await lookupArtwork(track)).toBe("https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg");
});

test("ニコニコだけが障害で、ほかに一致が無ければ例外にする", async () => {
  respondWith({ [NICO]: new Error("Nico search failed"), [COMBINED]: songs() });
  await expect(lookupArtwork(track)).rejects.toThrow("Nico search failed");
});

test("どちらにも無ければ、キーをヘッダーで渡して YouTube を探す", async () => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({
    [COMBINED]: songs(),
    [YOUTUBE]: {
      items: [
        video({ title: "[MV] Paper Comet / Test Singer", author: "Test Singer - Topic" }),
        video({ id: "bbbbbbbbbbb", title: "Paper Comet (Live)" }),
        video({ id: "ccccccccccc", author: "Fan Channel" }),
      ],
    },
  });

  expect(await lookupArtwork(track)).toBe("https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg");
  const request = requests.at(-1);
  expect(new Headers(request?.init?.headers).get("x-goog-api-key")).toBe("test-key");
  expect(request?.url.href).not.toContain("test-key");
});

test("YouTube の題名に含まれる文字参照を戻して比べる", async () => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({
    "api.deezer.com/search?Q&A 'n' Test Singer": songs(),
    "www.googleapis.com/youtube/v3/search?Q&A 'n' Test Singer": {
      items: [video({ title: "Q&amp;A &#39;n&#39;" })],
    },
  });
  expect(await lookupArtwork({ ...track, title: "Q&A 'n'" })).toBe(
    "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg",
  );
});

test.each([
  ["一致する動画が 2 本", [video(), video({ id: "bbbbbbbbbbb" })]],
  ["一致する動画が無い", [video({ author: "Fan Channel" })]],
])("YouTube に%sなら null を返す", async (_name, items) => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({ [COMBINED]: songs(), [YOUTUBE]: { items } });
  expect(await lookupArtwork(track)).toBeNull();
});

test.each([
  ["例外", new TypeError("invalid header value: test-key")],
  ["エラー応答", Response.json({ error: { message: "test-key" } }, { status: 403 })],
  ["不正な動画 ID", { items: [video({ id: "../test-key" })] }],
])("YouTube の%sは、キーを含まない例外にする", async (_name, reply) => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({ [COMBINED]: songs(), [YOUTUBE]: reply });

  const error = await lookupArtwork(track).catch((reason: unknown) => reason);
  expect(error).toEqual(new Error("YouTube search failed"));
  expect((error as Error).cause).toBeUndefined();
});

const GROUP_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_COVER = `https://coverartarchive.org/release-group/${GROUP_ID}/front-250`;
const RECORDING_SEARCH = `${MUSICBRAINZ}?recording:"Paper Comet" AND artist:"Test Singer"`;

function recording({
  id = "33333333-3333-4333-8333-333333333333",
  title = track.title,
  length = 200_000,
  groupId = GROUP_ID,
} = {}) {
  const credit = [
    {
      name: track.artist,
      artist: { id: "44444444-4444-4444-8444-444444444444", name: track.artist },
    },
  ];
  return {
    id,
    score: 100,
    title,
    length,
    video: null,
    "artist-credit": credit,
    releases: [
      {
        id: "55555555-5555-4555-8555-555555555555",
        title: "First Album",
        status: "Official",
        "artist-credit": credit,
        "release-group": { id: groupId, title: "First Album", "primary-type": "Album" },
      },
    ],
  };
}

const recordings = (...found: ReturnType<typeof recording>[]) => ({
  count: found.length,
  offset: 0,
  recordings: found,
});
const coverRedirect = () =>
  new Response(null, {
    status: 307,
    headers: { location: `https://archive.org/download/mbid-${GROUP_ID}/front.jpg` },
  });

function sentTo(host: string) {
  return requests.filter(({ url }) => url.host === host);
}

test("ほかの検索先に無ければ、MusicBrainz で一致した録音の作品の画像を使う", async () => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({
    [COMBINED]: songs(),
    [YOUTUBE]: { items: [] },
    [RECORDING_SEARCH]: recordings(
      recording({
        id: "66666666-6666-4666-8666-666666666666",
        title: "Paper Comet (Live)",
        length: 260_000,
        groupId: "77777777-7777-4777-8777-777777777777",
      }),
      recording(),
    ),
    [`coverartarchive.org/release-group/${GROUP_ID}/front-250?null`]: coverRedirect(),
  });

  expect(await lookupArtwork(track)).toBe(GROUP_COVER);
  expect(requests.map(({ url }) => url.host)).toEqual([
    "api.deezer.com",
    "snapshot.search.nicovideo.jp",
    "www.googleapis.com",
    "musicbrainz.org",
    "coverartarchive.org",
  ]);
  expect(requests.at(-1)?.init?.method).toBe("HEAD");
  expect(JSON.stringify([sentTo("musicbrainz.org"), sentTo("coverartarchive.org")])).not.toContain(
    "test-key",
  );
});

test("Deezer が障害でも、MusicBrainz で見つかれば画像を返す", async () => {
  respondWith({
    [COMBINED]: new TypeError("network down"),
    [RECORDING_SEARCH]: recordings(recording()),
    [`coverartarchive.org/release-group/${GROUP_ID}/front-250?null`]: coverRedirect(),
  });
  expect(await lookupArtwork(track)).toBe(GROUP_COVER);
});

test("MusicBrainz だけが障害で、ほかに一致が無ければ例外にする", async () => {
  respondWith({ [COMBINED]: songs(), [RECORDING_SEARCH]: new TypeError("network down") });
  await expect(lookupArtwork(track)).rejects.toThrow();
});

const withMembers = { ...track, artist: "Test Singer (Alice, Bob, Carol)" };
const MEMBERS_COMBINED = `api.deezer.com/search?Paper Comet ${withMembers.artist}`;

test("メンバー一覧を外した名前は、MusicBrainz にだけ送る", async () => {
  respondWith({
    [MEMBERS_COMBINED]: songs(),
    [RECORDING_SEARCH]: recordings(recording()),
    [`coverartarchive.org/release-group/${GROUP_ID}/front-250?null`]: coverRedirect(),
  });
  expect(await lookupArtwork(withMembers)).toBe(GROUP_COVER);
  expect(sentTo("api.deezer.com").map(({ url }) => url.searchParams.get("q"))).toEqual([
    `Paper Comet ${withMembers.artist}`,
  ]);
});

test("再生時間が分からなければ、メンバー一覧を外した名前では探さない", async () => {
  respondWith({
    [MEMBERS_COMBINED]: songs(),
    [RECORDING_SEARCH]: recordings(recording()),
    [`coverartarchive.org/release-group/${GROUP_ID}/front-250?null`]: coverRedirect(),
  });
  expect(await lookupArtwork({ ...withMembers, durationMs: null })).toBeNull();
});

test("曲名の末尾に客演名が補われた唯一の同名義・同尺の候補はジャケットに使う", async () => {
  respondWith({ [COMBINED]: songs(song({ title: "Paper Comet (feat. Guest)" })) });
  expect(await lookupArtwork(track)).toBe(cover("a"));
});

test.each([
  ["別人", song({ title: "Paper Comet (feat. Guest)", artist: "Other" })],
  ["別の曲", song({ title: "Comet (feat. Guest)" })],
  ["別の尺", song({ title: "Paper Comet (feat. Guest)", duration: 202 })],
  ["ライブ盤", song({ title: "Paper Comet (feat. Guest)", album: "Live in Tokyo" })],
  ["別版", song({ title: "Paper Comet (feat. Guest)", version: "Radio Edit" })],
])("客演名が付いた候補でも%sは除外する", async (_, candidate) => {
  respondWith({ [COMBINED]: songs(candidate) });
  expect(await lookupArtwork(track)).toBeNull();
});

test("客演名の違う候補が複数ある場合や長さ不明の場合は選ばない", async () => {
  const candidate = song({ title: "Paper Comet (feat. Guest)" });
  respondWith({ [COMBINED]: songs(candidate, song({ title: "Paper Comet (feat. Another)" })) });
  expect(await lookupArtwork(track)).toBeNull();
  respondWith({ [COMBINED]: songs(candidate) });
  expect(await lookupArtwork({ ...track, durationMs: null })).toBeNull();
});

test.each([
  "紙の彗星",
  "紙の彗星 (feat. Guest)",
])("翻訳された曲名 %s の候補に客演が付いていても名義と尺で照合する", async (title) => {
  respondWith({
    [`api.deezer.com/search?${title} Test Singer`]: songs(
      song({ title: "Paper Comet (feat. Guest)" }),
    ),
  });
  expect(await lookupArtwork({ ...track, title })).toBe(cover("a"));
});

test("客演名だけに日本語があっても別の曲を翻訳とみなさない", async () => {
  respondWith({ [COMBINED]: songs(song({ title: "Another Song (feat. ゲスト)" })) });
  expect(await lookupArtwork(track)).toBeNull();
});
