import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { lookupNicoArtwork } from "@/features/music/nico-artwork";

const track = { title: "夜の歌 [AI]", artist: "Example & Co", durationMs: 180_000 };
const thumbnailUrl = "https://nicovideo.cdn.nimg.jp/thumbnails/100/100.200";
const video = { contentId: "sm100", title: track.title, lengthSeconds: 180, thumbnailUrl };

const fetchMock = vi.fn<(url: URL, init?: RequestInit) => Promise<Response>>();

function buildThumbInfo(nickname: string) {
  return `<?xml version="1.0" encoding="UTF-8"?><nicovideo_thumb_response status="ok"><thumb><video_id>sm100</video_id><description>&lt;user_nickname&gt;Other&lt;/user_nickname&gt;</description><user_id>1</user_id>${nickname}</thumb></nicovideo_thumb_response>`;
}

const matchingInfo = buildThumbInfo("<user_nickname>Example &amp; Co</user_nickname>");

function respondWith({
  videos = [video],
  info = matchingInfo,
}: {
  videos?: unknown[];
  info?: string;
}) {
  fetchMock.mockImplementation(async (url) => {
    if (url.hostname === "snapshot.search.nicovideo.jp") {
      return Response.json({ meta: { status: 200, totalCount: videos.length }, data: videos });
    }
    if (url.href === "https://ext.nicovideo.jp/api/getthumbinfo/sm100") return new Response(info);
    throw new Error("想定していない通信先");
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it("題名・長さ・投稿者が一致した動画のサムネイルを、公式の検索から返す", async () => {
  respondWith({});
  await expect(lookupNicoArtwork(track)).resolves.toBe(thumbnailUrl);

  const [url] = fetchMock.mock.calls[0];
  expect(url.origin + url.pathname).toBe(
    "https://snapshot.search.nicovideo.jp/api/v2/snapshot/video/contents/search",
  );
  expect(Object.fromEntries(url.searchParams)).toEqual({
    q: track.title,
    targets: "title",
    fields: "contentId,title,lengthSeconds,thumbnailUrl",
    _sort: "-viewCounter",
    _limit: "5",
    _context: "utopi-a.dev",
  });
});

it("末尾に「.数字」が付かない古い動画のサムネイルも返す", async () => {
  const oldThumbnailUrl = "https://nicovideo.cdn.nimg.jp/thumbnails/100/100";
  respondWith({ videos: [{ ...video, thumbnailUrl: oldThumbnailUrl }] });
  await expect(lookupNicoArtwork(track)).resolves.toBe(oldThumbnailUrl);
});

it.each([
  ["全角半角と大文字小文字", "ＥＸＡＭＰＬＥ &amp; co"],
  ["10 進の文字参照", "Example &#38; Co"],
  ["16 進の文字参照", "Example &#x26; Co"],
])("投稿者名の%sの違いは同じ名前とみなす", async (_, nickname) => {
  respondWith({ info: buildThumbInfo(`<user_nickname>${nickname}</user_nickname>`) });
  await expect(lookupNicoArtwork(track)).resolves.toBe(thumbnailUrl);
});

it.each([
  [178, thumbnailUrl],
  [182, thumbnailUrl],
  [177, thumbnailUrl],
  [183, thumbnailUrl],
  [165, thumbnailUrl],
  [195, thumbnailUrl],
  [164, null],
  [196, null],
  [0, null],
])("180 秒の曲に対する %i 秒の動画は %s になる", async (lengthSeconds, expected) => {
  respondWith({ videos: [{ ...video, lengthSeconds }] });
  await expect(lookupNicoArtwork(track)).resolves.toBe(expected);
});

it("題名や長さが違う動画が混ざっていても、一致する 1 本を選ぶ", async () => {
  respondWith({
    videos: [
      { ...video, contentId: "sm101", title: `${track.title} Remix` },
      { ...video, contentId: "sm102", lengthSeconds: 90 },
      video,
    ],
  });
  await expect(lookupNicoArtwork(track)).resolves.toBe(thumbnailUrl);
});

it.each([
  ["検索結果がない", []],
  ["題名が部分一致だけ", [{ ...video, title: `${track.title} Remix` }]],
  ["一致する動画が複数ある", [video, { ...video, contentId: "sm101" }]],
  ["通常の動画の ID ではない", [{ ...video, contentId: "so100" }]],
  ["ID に余分な文字がある", [{ ...video, contentId: "sm100/../sm1" }]],
  ["画像がない", [{ ...video, thumbnailUrl: null }]],
])("%sなら null を返し、投稿者は問い合わせない", async (_, videos) => {
  respondWith({ videos });
  await expect(lookupNicoArtwork(track)).resolves.toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it.each([
  "http://nicovideo.cdn.nimg.jp/thumbnails/100/100.200",
  "https://images.example/thumbnails/100/100.200",
  "https://nicovideo.cdn.nimg.jp/thumbnails/101/100.200",
  "https://nicovideo.cdn.nimg.jp/thumbnails/100/101.200",
  "https://nicovideo.cdn.nimg.jp/thumbnails/100/100.200?size=1",
  "https://nicovideo.cdn.nimg.jp/thumbnails/100/100.200/../1",
  "https://nicovideo.cdn.nimg.jp/thumbnails/101/100",
  "https://nicovideo.cdn.nimg.jp/thumbnails/100/101",
  "https://nicovideo.cdn.nimg.jp/thumbnails/101/101",
  "https://nicovideo.cdn.nimg.jp/thumbnails/100/100.",
  "https://nicovideo.cdn.nimg.jp/thumbnails/100/100?size=1",
  "https://nicovideo.cdn.nimg.jp/thumbnails/100/100/../1",
])("決まった形でない画像の URL は返さない: %s", async (url) => {
  respondWith({ videos: [{ ...video, thumbnailUrl: url }] });
  await expect(lookupNicoArtwork(track)).resolves.toBeNull();
});

it.each([
  ["投稿者が違う", buildThumbInfo("<user_nickname>Other</user_nickname>")],
  ["投稿者名がない", buildThumbInfo("")],
  [
    "動画が削除されている",
    '<?xml version="1.0"?><nicovideo_thumb_response status="fail"><error><code>DELETED</code></error></nicovideo_thumb_response>',
  ],
])("%sなら null を返す", async (_, info) => {
  respondWith({ info });
  await expect(lookupNicoArtwork(track)).resolves.toBeNull();
});

it.each([
  { ...track, durationMs: null },
  { ...track, title: " " },
  { ...track, artist: " " },
])("照合に必要な情報が欠けた曲は、問い合わせずに null を返す", async (incomplete) => {
  await expect(lookupNicoArtwork(incomplete)).resolves.toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("検索式として不正な題名は null を返す", async () => {
  fetchMock.mockResolvedValue(new Response("{}", { status: 400 }));
  await expect(lookupNicoArtwork(track)).resolves.toBeNull();
});

it.each([429, 500, 503])("検索の HTTP %i は例外にする", async (status) => {
  fetchMock.mockResolvedValue(new Response("", { status }));
  await expect(lookupNicoArtwork(track)).rejects.toThrow();
});

it("通信の失敗は例外にする", async () => {
  fetchMock.mockRejectedValue(new TypeError("fetch failed"));
  await expect(lookupNicoArtwork(track)).rejects.toThrow();
});

it.each([
  ["HTTP 503", new Response("", { status: 503 })],
  ["XML でない応答", new Response("<html></html>")],
])("動画情報の%sは例外にする", async (_, response) => {
  fetchMock.mockResolvedValueOnce(Response.json({ data: [video] })).mockResolvedValueOnce(response);
  await expect(lookupNicoArtwork(track)).rejects.toThrow();
});

it("壊れた JSON の例外に、応答の中身を含めない", async () => {
  fetchMock.mockResolvedValue(new Response(track.title));
  const error = await lookupNicoArtwork(track).catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).not.toContain("夜の歌");
  expect((error as Error).cause).toBeUndefined();
});

it("同じ題名のMVが増えても2秒以内の候補を優先する", async () => {
  respondWith({ videos: [video, { ...video, contentId: "sm102", lengthSeconds: 192 }] });
  await expect(lookupNicoArtwork(track)).resolves.toBe(thumbnailUrl);
});

it("15秒以内に複数の候補が残るときは選ばない", async () => {
  respondWith({
    videos: [
      { ...video, lengthSeconds: 168 },
      { ...video, contentId: "sm102", lengthSeconds: 192 },
    ],
  });
  await expect(lookupNicoArtwork(track)).resolves.toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("15秒以内でも投稿者が異なるときは選ばない", async () => {
  respondWith({
    videos: [{ ...video, lengthSeconds: 194 }],
    info: buildThumbInfo("<user_nickname>Other</user_nickname>"),
  });
  await expect(lookupNicoArtwork(track)).resolves.toBeNull();
});
