import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { type ArtworkInput, lookupTrackMetadata } from "@/features/music/artwork-lookup";

async function lookupArtwork(input: ArtworkInput) {
  return (await lookupTrackMetadata(input)).url;
}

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
    const query =
      url.searchParams.get("q") ??
      url.searchParams.get("query") ??
      url.searchParams.get("term") ??
      url.searchParams.get("id");
    const reply = replies[`${url.host}${url.pathname}?${query}`];
    if (
      reply === undefined &&
      url.href.startsWith("https://www.googleapis.com/youtube/v3/videos?") &&
      query === "abcdefghijk"
    )
      return Response.json({ items: [{ id: query, contentDetails: { duration: "PT3M20S" } }] });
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
const DETAIL = "api.deezer.com/track/1?null";
const YOUTUBE = "www.googleapis.com/youtube/v3/search?Paper Comet Test Singer";

// MusicBrainz への送信間隔はテストをまたいで数えるので、時計を巻き戻さず待ち時間だけを飛ばす
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
  vi.setTimerTickMode("nextTimerAsync");
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  // YouTube の送信停止は 1 時間続くので、前のテストの分を終わらせる
  vi.advanceTimersByTime(60 * 60 * 1_000);
  requests.length = 0;
  vi.stubEnv("YOUTUBE_API_KEY", "");
  vi.stubEnv("MUSIC_ITUNES_LOOKUP", "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("曲名とアーティスト名が一致した曲の画像を返し、その 2 つと曲の ID だけを送る", async () => {
  respondWith({
    [COMBINED]: songs(song({ title: "ＰＡＰＥＲ  comet" })),
    [DETAIL]: song(),
  });

  expect(await lookupArtwork(track)).toBe(cover("a"));
  expect(requests.map(({ url }) => url.href)).toEqual([
    "https://api.deezer.com/search?q=Paper+Comet+Test+Singer&limit=10",
    "https://api.deezer.com/track/1",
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

test("ほかの検索先で見つからなければ、キーをヘッダーで渡して YouTube を探す", async () => {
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
  const calls = sentTo("www.googleapis.com");
  expect(calls.map(({ url }) => url.pathname)).toEqual([
    "/youtube/v3/search",
    "/youtube/v3/videos",
  ]);
  for (const request of calls) {
    expect(new Headers(request.init?.headers).get("x-goog-api-key")).toBe("test-key");
    expect(request.url.href).not.toContain("test-key");
  }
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

test("同意前にも表示できる MusicBrainz の画像を優先し、YouTube を呼ばない", async () => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({
    [COMBINED]: songs(),
    [YOUTUBE]: { items: [video()] },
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

const languages = () =>
  requests.map(({ url, init }) => [
    url.pathname,
    new Headers(init?.headers).get("accept-language"),
  ]);
const japanese = song({ title: "紙の彗星", artist: "試験歌手" });

test.each([
  {
    input: { title: "1 infinite Moon", artist: "MitoTsukino", durationMs: 259_140 },
    ids: { id: 4483304172, artistId: 107310232 },
    duration: 259,
    others: [],
    expected: { title: "無限の光", artist: "月ノ美兎" },
  },
  {
    input: { title: "Brain Rot", artist: "Tokyo Manaka - Topic", durationMs: 122_889 },
    ids: { id: 3832340111, artistId: 261727721 },
    duration: 123,
    others: [
      song({ id: 2, title: "Brain Rot", artist: "Other Singer", artistId: 11, duration: 123 }),
      song({ id: 3, title: "Brain Rot 2", artist: "Tokyo Manaka", duration: 123 }),
    ],
    expected: { title: "ブレインロット", artist: "東京真中" },
  },
])("英語で一致した $input.title を同じ ID の日本語名にする", async (example) => {
  const { input, ids, duration, others, expected } = example;
  const artist = input.artist.replace(" - Topic", "");
  const detail = song({ ...ids, ...expected, duration });
  respondWith({
    [`api.deezer.com/search?${input.title} ${artist}`]: songs(
      ...others,
      song({ ...ids, title: input.title, artist, duration }),
    ),
    [`api.deezer.com/track/${ids.id}?null`]: detail,
  });
  expect(await lookupTrackMetadata(input)).toEqual({
    url: cover("a"),
    localization: { ...expected, deezerTrackId: ids.id, deezerArtistId: ids.artistId },
  });
  expect(languages()).toEqual([
    ["/search", "en"],
    [`/track/${ids.id}`, "ja"],
  ]);
});

test("日本語の詳細が 1 秒遅れて届いても採用する", async () => {
  respondWith({ [COMBINED]: songs(song()), [DETAIL]: japanese });
  const respond = fetch;
  vi.stubGlobal("fetch", async (input: URL, init?: RequestInit) => {
    if (input.pathname === "/track/1") await new Promise((resolve) => setTimeout(resolve, 1_000));
    return respond(input, init);
  });
  expect((await lookupTrackMetadata(track)).localization?.title).toBe("紙の彗星");
});

test.each([
  ["曲名", song({ title: "紙の彗星" }), { title: "紙の彗星", artist: "Test Singer" }],
  ["名義", song({ artist: "試験歌手" }), { title: "Paper Comet", artist: "試験歌手" }],
])("%sだけが日本語なら、もう片方は整形済みの入力を残す", async (_name, detail, names) => {
  respondWith({ [COMBINED]: songs(song()), [DETAIL]: detail });
  expect(
    (await lookupTrackMetadata({ ...track, artist: "Test Singer - Topic" })).localization,
  ).toEqual({ ...names, deezerTrackId: 1, deezerArtistId: 10 });
});

test.each([
  ["曲の ID が違う", { ...japanese, id: 2 }],
  ["アーティストの ID が違う", { ...japanese, artist: { id: 11, name: "試験歌手" } }],
  ["尺が違う", { ...japanese, duration: 204 }],
  ["ライブ版", { ...japanese, title: "紙の彗星 (ライブ)" }],
  ["曲名に出ない別版", { ...japanese, title_version: "(Radio Edit)" }],
  ["客演が増えた", { ...japanese, title: "紙の彗星 feat. ゲスト" }],
  ["日本語でない", song()],
  ["韓国語", song({ title: "종이 혜성" })],
  ["片方が別の英語名", { ...japanese, title: "Another Song" }],
  ["501 文字", { ...japanese, title: "彗".repeat(501) }],
  ["NUL を含む", { ...japanese, title: "紙の\0彗星" }],
  ["通信の失敗", new TypeError("network down")],
  ["HTTP エラー", new Response("busy", { status: 503 })],
  ["利用上限エラー", { error: { type: "Exception", message: "Quota", code: 4 } }],
])("日本語の詳細が%sなら、画像だけを返す", async (_name, detail) => {
  respondWith({ [COMBINED]: songs(song()), [DETAIL]: detail });
  expect(await lookupTrackMetadata(track)).toEqual({ url: cover("a") });
  expect(requests).toHaveLength(2);
});

test("500 文字の日本語名は採用する", async () => {
  const title = "彗".repeat(500);
  respondWith({ [COMBINED]: songs(song()), [DETAIL]: { ...japanese, title } });
  expect((await lookupTrackMetadata(track)).localization?.title).toBe(title);
});

test.each([
  ["客演", "Paper Comet (feat. Guest)", "紙の彗星"],
  ["別版", "Paper Comet (Radio Edit)", "紙の彗星"],
  ["副題", "Paper Comet - Piano", "紙の彗星"],
])("%sが日本語の曲名で消えていれば採用しない", async (_name, title, found) => {
  respondWith({
    [`api.deezer.com/search?${title} Test Singer`]: songs(song({ title })),
    [DETAIL]: { ...japanese, title: found },
  });
  expect(await lookupTrackMetadata({ ...track, title })).toEqual({ url: cover("a") });
});

test("客演が日本語の曲名にも残っていれば採用する", async () => {
  const title = "Paper Comet (feat. Guest)";
  respondWith({
    [`api.deezer.com/search?${title} Test Singer`]: songs(song({ title })),
    [DETAIL]: { ...japanese, title: "紙の彗星 (feat. ゲスト)" },
  });
  expect((await lookupTrackMetadata({ ...track, title })).localization?.title).toBe(
    "紙の彗星 (feat. ゲスト)",
  );
});

test.each([
  ["同じ名前の録音が複数の ID にある", songs(song(), song({ id: 2 })), track.durationMs],
  ["再生時間が分からない", songs(song()), null],
  ["版が曲名に出ていない", songs(song({ version: "(Radio Edit)" })), track.durationMs],
])("%sなら、日本語の詳細を問い合わせない", async (_name, reply, durationMs) => {
  respondWith({ [COMBINED]: reply, [DETAIL]: japanese });
  expect(await lookupTrackMetadata({ ...track, durationMs })).toEqual({ url: cover("a") });
  expect(requests).toHaveLength(1);
});

test("Deezer に画像が無くても日本語名を返し、画像はほかの検索先から使う", async () => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({
    [COMBINED]: songs(song({ image: null })),
    [DETAIL]: japanese,
    [YOUTUBE]: { items: [video()] },
  });
  expect(await lookupTrackMetadata(track)).toEqual({
    url: "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg",
    localization: {
      title: "紙の彗星",
      artist: "試験歌手",
      deezerTrackId: 1,
      deezerArtistId: 10,
    },
  });
});

test("曲名が一致せず尺と名義だけで認めた候補は、画像だけに使う", async () => {
  respondWith({
    [COMBINED]: songs(localized),
    [ARTIST_ONLY]: { data: [{ id: 10, name: "Test Singer" }] },
  });
  expect(await lookupTrackMetadata(track)).toEqual({ url: cover("a") });
});

const nonsense = { title: "ナンセンスナンセンス", artist: "frederic", durationMs: 200_400 };
const NONSENSE = "api.deezer.com/search?ナンセンスナンセンス frederic";
const FREDERIC = "api.deezer.com/search/artist?frederic";
const nonsenseSong = song({ title: nonsense.title, artist: "フレデリック" });
const nonsenseNames = {
  title: "ナンセンスナンセンス",
  artist: "フレデリック",
  deezerTrackId: 1,
  deezerArtistId: 10,
};

test("日本語の曲名と英語の名義は、英語で探したアーティストの同じ ID で日本語名にする", async () => {
  respondWith({
    [NONSENSE]: songs(nonsenseSong),
    [FREDERIC]: { data: [{ id: 10, name: "Frederic" }] },
  });
  expect(await lookupTrackMetadata(nonsense)).toEqual({
    url: cover("a"),
    localization: nonsenseNames,
  });
  expect(languages()).toEqual([
    ["/search", "ja"],
    ["/search/artist", "en"],
  ]);
});

test("同じ曲名の別人が並んでも、ID が一致した 1 件だけを日本語名にする", async () => {
  respondWith({
    [NONSENSE]: songs(song({ ...nonsense, id: 2, artistId: 11, artist: "別の歌手" }), nonsenseSong),
    [FREDERIC]: { data: [{ id: 10, name: "frederic" }] },
  });
  expect(await lookupTrackMetadata(nonsense)).toEqual({ url: null, localization: nonsenseNames });
});

test.each([
  ["英語の名義が検索結果に無い", songs(nonsenseSong), [{ id: 10, name: "フレデリック" }]],
  ["アーティストの ID が違う", songs(nonsenseSong), [{ id: 11, name: "frederic" }]],
  ["尺が違う", songs({ ...nonsenseSong, duration: 202 }), [{ id: 10, name: "frederic" }]],
  [
    "同じアーティストの録音が複数の ID にある",
    songs(nonsenseSong, { ...nonsenseSong, id: 2 }),
    [{ id: 10, name: "frederic" }],
  ],
])("日本語の曲名でも%sなら名前を採用しない", async (_name, reply, artists) => {
  respondWith({ [NONSENSE]: reply, [FREDERIC]: { data: artists } });
  expect(await lookupTrackMetadata(nonsense)).toEqual({ url: null });
});

test("日本語名のためだけのアーティスト検索が失敗しても、例外にしない", async () => {
  respondWith({
    [NONSENSE]: songs({ ...nonsenseSong, album: { title: "First Album", cover_medium: null } }),
    [FREDERIC]: new TypeError("network down"),
  });
  expect(await lookupTrackMetadata(nonsense)).toEqual({ url: null });
});

const COVER_TITLE = "仮装狂騒曲 / covered by しぐれうい&花譜&星街すいせい";
const UI = "しぐれうい";
const UI_CHANNEL = "しぐれうい / Ui Shigure";
const FOUND_VIDEO = "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg";

function lookupOnYoutube({
  title = "仮装狂騒曲",
  artist = UI,
  videos,
}: {
  title?: string;
  artist?: string;
  videos: ReturnType<typeof video>[];
}) {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({
    [`api.deezer.com/search?${title} ${artist}`]: songs(),
    [`snapshot.search.nicovideo.jp/api/v2/snapshot/video/contents/search?${title}`]: { data: [] },
    [`www.googleapis.com/youtube/v3/search?${title} ${artist}`]: { items: videos },
  });
  return lookupArtwork({ title, artist, durationMs: 200_400 });
}

test.each([
  ["仮装狂騒曲", UI, COVER_TITLE, UI],
  ["仮装狂騒曲", UI, COVER_TITLE, UI_CHANNEL],
  ["仮装狂騒曲", UI_CHANNEL, COVER_TITLE, UI],
  ["仮装狂騒曲", "Ui Shigure", COVER_TITLE, UI_CHANNEL],
  [COVER_TITLE, UI, COVER_TITLE, UI_CHANNEL],
  [COVER_TITLE, UI, "【MV】仮装狂騒曲（Covered by 花譜 × 星街すいせい × しぐれうい）", UI],
  ["仮装狂騒曲", UI, "【歌ってみた】仮装狂騒曲／しぐれうい", UI_CHANNEL],
  ["仮装狂騒曲", UI, "仮装狂騒曲 / しぐれうい【cover】", UI],
  ["仮装狂騒曲 (cover)", UI, COVER_TITLE, UI],
  ["仮装狂騒曲", UI, "【公式MV】仮装狂騒曲 / しぐれうい / Ui Shigure", UI_CHANNEL],
  ["仮装狂騒曲", UI, "[Official] 仮装狂騒曲", UI],
  ["Paper Comet", "A & B", "Paper Comet covered by A & B", "A & B"],
])("%s（%s）に、本人の動画 %s（%s）の画像を使う", async (title, artist, found, author) => {
  expect(await lookupOnYoutube({ title, artist, videos: [video({ title: found, author })] })).toBe(
    FOUND_VIDEO,
  );
});

test.each([
  ["原曲の投稿者", "仮装狂騒曲", "仮装狂騒曲", "原曲の歌手"],
  ["別人のカバー", "仮装狂騒曲", "仮装狂騒曲 / covered by 別の歌手", "別の歌手"],
  ["別人による転載", "仮装狂騒曲", COVER_TITLE, "別の歌手"],
  ["歌唱者に本人がいない動画", "仮装狂騒曲", "仮装狂騒曲 / covered by 花譜&星街すいせい", UI],
  ["本人の名前を含むだけの歌唱者", "仮装狂騒曲", "仮装狂騒曲 / covered by しぐれういろう", UI],
  ["別の曲", "仮装狂騒曲", "狂騒曲 / covered by しぐれうい", UI],
  ["原曲者の併記", "仮装狂騒曲", "仮装狂騒曲 / 原曲の歌手 covered by しぐれうい", UI],
  ["ライブ版", "仮装狂騒曲", "仮装狂騒曲 (Live) / covered by しぐれうい", UI],
  ["末尾がライブ版", "仮装狂騒曲", "仮装狂騒曲 / covered by しぐれうい&花譜 (Live)", UI],
  ["末尾が短縮版", "仮装狂騒曲", "仮装狂騒曲 / covered by しぐれうい&花譜 short ver.", UI],
  ["予告", "仮装狂騒曲", "仮装狂騒曲 / covered by しぐれうい&花譜 #shorts", UI],
  ["歌唱者の違うカバー", COVER_TITLE, "仮装狂騒曲 / covered by しぐれうい", UI],
  ["歌唱者の分からないカバー", COVER_TITLE, "仮装狂騒曲 (cover)", UI],
  ["カバーでない本人の動画", "仮装狂騒曲 (cover)", "【公式】仮装狂騒曲", UI],
  ["ファンのチャンネル", "仮装狂騒曲", COVER_TITLE, "しぐれうい / Fan Channel"],
  ["切り抜きのチャンネル", "仮装狂騒曲", COVER_TITLE, "しぐれうい / Ui Shigure 切り抜き"],
  ["日本語どうしの連名", "仮装狂騒曲", COVER_TITLE, "しぐれうい / 花譜"],
])("%sは使わない", async (_name, title, found, author) => {
  expect(await lookupOnYoutube({ title, videos: [video({ title: found, author })] })).toBeNull();
});

test("英字の併記だけが違う名義は、同じ人とみなさない", async () => {
  expect(
    await lookupOnYoutube({
      artist: UI_CHANNEL,
      videos: [video({ title: "仮装狂騒曲", author: "しぐれうい / Someone Else" })],
    }),
  ).toBeNull();
});

test("本人のカバー動画が 2 本あれば選ばない", async () => {
  expect(
    await lookupOnYoutube({
      videos: [
        video({ title: COVER_TITLE, author: UI }),
        video({ id: "bbbbbbbbbbb", title: "仮装狂騒曲 / covered by しぐれうい", author: UI }),
      ],
    }),
  ).toBeNull();
});

test("曲名と名義がそのまま一致する動画は、カバーの動画が並んでも使う", async () => {
  expect(
    await lookupOnYoutube({
      videos: [
        video({ id: "bbbbbbbbbbb", title: COVER_TITLE, author: UI }),
        video({ title: "仮装狂騒曲", author: UI }),
      ],
    }),
  ).toBe(FOUND_VIDEO);
});

test.each([
  403, 429,
])("YouTube が %i を返したら 1 時間は送らず、その後に再開する", async (status) => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({ [COMBINED]: songs(), [YOUTUBE]: new Response("test-key", { status }) });
  await expect(lookupArtwork(track)).rejects.toThrow("YouTube search failed");

  respondWith({ [COMBINED]: songs(), [YOUTUBE]: { items: [video()] } });
  vi.advanceTimersByTime(59 * 60 * 1_000);
  await expect(lookupArtwork(track)).rejects.toThrow("YouTube search failed");
  expect(sentTo("www.googleapis.com")).toHaveLength(1);

  vi.advanceTimersByTime(60 * 1_000);
  expect(await lookupArtwork(track)).toBe(FOUND_VIDEO);
});

test("YouTube の一時的な障害では、次の曲の送信を止めない", async () => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({ [COMBINED]: songs(), [YOUTUBE]: new Response("busy", { status: 503 }) });
  await expect(lookupArtwork(track)).rejects.toThrow("YouTube search failed");
  respondWith({ [COMBINED]: songs(), [YOUTUBE]: { items: [video()] } });
  expect(await lookupArtwork(track)).toBe(FOUND_VIDEO);
});

const itunes = {
  url: "https://is1-ssl.mzstatic.com/image/thumb/example/100x100bb.jpg",
  itunesUrl: "https://itunes.apple.com/jp/album/example/1?i=2&app=itunes",
};

const ITUNES = "itunes.apple.com/search?Paper Comet Test Singer";
const store = {
  results: [
    {
      kind: "song",
      artistId: 10,
      trackId: 2,
      collectionId: 1,
      artistName: track.artist,
      trackName: track.title,
      trackTimeMillis: track.durationMs,
      trackViewUrl: "https://music.apple.com/jp/album/example/1?i=2",
      collectionName: "First Album",
      artworkUrl100: itunes.url,
      trackPrice: 255,
      currency: "JPY",
    },
  ],
};
const stores = () => requests.filter(({ url }) => url.host === "itunes.apple.com");

test("iTunes で見つけたら YouTube を検索せず、日本語名と一緒に返す", async () => {
  vi.stubEnv("MUSIC_ITUNES_LOOKUP", "true");
  vi.stubEnv("YOUTUBE_API_KEY", "test");
  respondWith({ [COMBINED]: songs(song({ image: null })), [DETAIL]: japanese, [ITUNES]: store });
  expect(stores()).toHaveLength(0);
  expect(await lookupTrackMetadata({ ...track, artist: "Test Singer - Topic" })).toEqual({
    ...itunes,
    localization: {
      title: "紙の彗星",
      artist: "試験歌手",
      deezerTrackId: 1,
      deezerArtistId: 10,
    },
  });
  expect(stores()).toHaveLength(1);
  expect(requests.at(-1)?.url.host).toBe("itunes.apple.com");
});

test("ほかで見つかった曲は iTunes に送らない", async () => {
  vi.stubEnv("MUSIC_ITUNES_LOOKUP", "true");
  respondWith({ [COMBINED]: songs(song()), [DETAIL]: song() });
  expect(await lookupTrackMetadata(track)).toEqual({ url: cover("a") });
  expect(stores()).toHaveLength(0);
});

test("MusicBrainz と iTunes の両方に候補があれば MusicBrainz の画像を使い、iTunes に送らない", async () => {
  vi.stubEnv("MUSIC_ITUNES_LOOKUP", "true");
  respondWith({
    [COMBINED]: songs(),
    [RECORDING_SEARCH]: recordings(recording()),
    [`coverartarchive.org/release-group/${GROUP_ID}/front-250?null`]: coverRedirect(),
    [ITUNES]: store,
  });
  expect(await lookupTrackMetadata(track)).toEqual({ url: GROUP_COVER });
  expect(stores()).toHaveLength(0);
});

test("MusicBrainz が障害なら iTunes で補い、YouTube には送らない", async () => {
  vi.stubEnv("MUSIC_ITUNES_LOOKUP", "true");
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({
    [COMBINED]: songs(),
    [RECORDING_SEARCH]: new TypeError("network down"),
    [ITUNES]: store,
    [YOUTUBE]: { items: [video()] },
  });
  expect(await lookupTrackMetadata(track)).toEqual(itunes);
  expect(requests.map(({ url }) => url.host)).toEqual([
    "api.deezer.com",
    "snapshot.search.nicovideo.jp",
    "musicbrainz.org",
    "itunes.apple.com",
  ]);
});

test.each([
  "",
  "false",
  "1",
])("MUSIC_ITUNES_LOOKUP が「%s」なら iTunes に送らない", async (value) => {
  vi.stubEnv("MUSIC_ITUNES_LOOKUP", value);
  respondWith({ [COMBINED]: songs() });
  expect(await lookupTrackMetadata(track)).toEqual({ url: null });
  expect(stores()).toHaveLength(0);
});

test("ほかの検索先が障害でも、iTunes で見つかれば返す", async () => {
  vi.stubEnv("MUSIC_ITUNES_LOOKUP", "true");
  respondWith({ [COMBINED]: new TypeError("network down"), [ITUNES]: store });
  expect(await lookupTrackMetadata(track)).toEqual(itunes);
});

test("iTunes の障害は「画像なし」にせず例外にする", async () => {
  vi.stubEnv("MUSIC_ITUNES_LOOKUP", "true");
  respondWith({ [COMBINED]: songs(), [ITUNES]: new Error("offline") });
  await expect(lookupTrackMetadata(track)).rejects.toThrow("iTunes search failed");
});

test("ラブライブ！というアルバム名をライブ録音と誤認しない", async () => {
  respondWith({ [COMBINED]: songs(song({ album: "ラブライブ！" })), [DETAIL]: song() });
  expect(await lookupArtwork(track)).toBe(cover("a"));
});

test.each([
  ["PT3M4S", null],
  ["PT3M5S", FOUND_VIDEO],
  ["PT3M10S", FOUND_VIDEO],
  ["PT3M24S", FOUND_VIDEO],
  ["PT3M35S", FOUND_VIDEO],
  ["PT3M36S", null],
  ["PT3M23S", FOUND_VIDEO],
  ["PT0S", null],
  ["invalid", null],
])("動画の長さ %s が再生時間の前後15秒以内の場合だけ採用する", async (duration, expected) => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({
    [COMBINED]: songs(),
    [YOUTUBE]: { items: [video()] },
    "www.googleapis.com/youtube/v3/videos?abcdefghijk": {
      items: [{ id: "abcdefghijk", contentDetails: { duration } }],
    },
  });
  expect(await lookupArtwork({ ...track, durationMs: 200_000 })).toBe(expected);
});

test("MusicBrainz が一時的に使えなくても YouTube の照合は続ける", async () => {
  vi.stubEnv("YOUTUBE_API_KEY", "test-key");
  respondWith({
    [COMBINED]: songs(),
    [RECORDING_SEARCH]: new Error("offline"),
    [YOUTUBE]: { items: [video()] },
  });
  expect(await lookupArtwork(track)).toBe(FOUND_VIDEO);
  expect(requests.map(({ url }) => url.host)).toEqual([
    "api.deezer.com",
    "snapshot.search.nicovideo.jp",
    "musicbrainz.org",
    "www.googleapis.com",
    "www.googleapis.com",
  ]);
});
