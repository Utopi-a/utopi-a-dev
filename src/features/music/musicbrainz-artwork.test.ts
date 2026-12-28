import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SINGLE_ID = "ccca9c84-f769-4da9-b29b-8f1217875820";
const ALBUM_ID = "993f426b-23ae-4111-a30f-53617fce04f9";
const LIVE_ID = "15442bce-ffdd-4f48-bfa0-ca864605c529";
const TRACK = {
  title: "絶対零度θノヴァティック",
  artist: "ワルキューレ",
  durationMs: 282_533 as number | null,
};

function buildRelease({
  id = SINGLE_ID,
  title = "絶対零度θノヴァティック / 破滅の純情",
  status = "Official",
  type = "Single",
  secondaryTypes,
}: {
  id?: string;
  title?: string;
  status?: string;
  type?: string;
  secondaryTypes?: string[];
} = {}) {
  return {
    title,
    status,
    "release-group": { id, title, "primary-type": type, "secondary-types": secondaryTypes },
  };
}

const SINGLE = buildRelease();
const ALBUM = buildRelease({ id: ALBUM_ID, title: "Walküre Trap!", type: "Album" });
const LIVE = buildRelease({
  id: LIVE_ID,
  title: "ワルキューレがとまらない at 横浜アリーナ",
  type: "Other",
  secondaryTypes: ["Live"],
});

function buildRecording(overrides: Record<string, unknown> = {}) {
  return {
    title: TRACK.title,
    length: 281_400,
    video: null,
    "artist-credit": [{ name: TRACK.artist }],
    releases: [ALBUM, SINGLE],
    ...overrides,
  };
}

const fetchMock = vi.fn<typeof fetch>();
let lookup: typeof import("./musicbrainz-artwork").lookupMusicBrainzArtwork;

function respond({
  recordings,
  covers = {},
}: {
  recordings: unknown[];
  covers?: Record<string, number | Error>;
}) {
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (url.host === "musicbrainz.org") return Response.json({ recordings });
    const cover = covers[url.pathname.split("/")[2]] ?? 307;
    if (cover instanceof Error) throw cover;
    return new Response(null, {
      status: cover,
      headers: { Location: "https://archive.org/elsewhere.jpg" },
    });
  });
}

function coverUrl(id: string) {
  return `https://coverartarchive.org/release-group/${id}/front-250`;
}

function requestedUrls() {
  return fetchMock.mock.calls.map(([input]) => new URL(String(input)));
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
  // 検索間隔の記録はモジュールが持つので、テストごとに読み直す
  vi.resetModules();
  ({ lookupMusicBrainzArtwork: lookup } = await import("./musicbrainz-artwork"));
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("lookupMusicBrainzArtwork", () => {
  it("アルバムよりシングルを優先し、転送先ではなく固定の URL を返す", async () => {
    respond({ recordings: [buildRecording()] });

    expect(await lookup(TRACK)).toBe(coverUrl(SINGLE_ID));

    const [search, cover] = fetchMock.mock.calls;
    const url = new URL(String(search[0]));
    expect(url.origin + url.pathname).toBe("https://musicbrainz.org/ws/2/recording/");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      query: 'recording:"絶対零度θノヴァティック" AND artist:"ワルキューレ"',
      fmt: "json",
      limit: "5",
    });
    expect(search[1]).toMatchObject({
      headers: { "User-Agent": "utopi-a-music/1.0 (https://www.utopi-a.dev/music)" },
      redirect: "error",
      cache: "no-store",
      signal: expect.any(AbortSignal),
    });
    expect(cover[1]).toMatchObject({
      method: "HEAD",
      redirect: "manual",
      signal: expect.any(AbortSignal),
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("検索式の引用符とバックスラッシュをエスケープする", async () => {
    respond({ recordings: [] });

    expect(await lookup({ ...TRACK, title: 'a" OR \\b', artist: 'c"' })).toBeNull();
    expect(requestedUrls()[0].searchParams.get("query")).toBe(
      'recording:"a\\" OR \\\\b" AND artist:"c\\""',
    );
  });

  it.each([
    ["別のアーティスト", { "artist-credit": [{ name: "別の歌手" }] }],
    ["共演者がいる", { "artist-credit": [{ name: TRACK.artist }, { name: "別の歌手" }] }],
    ["別の曲名", { title: `${TRACK.title} II` }],
    ["長さの差が 3 秒を超える", { length: TRACK.durationMs! + 3_001 }],
    ["長さが不明", { length: null }],
    ["映像", { video: true }],
    ["ライブ録音", { disambiguation: "live, 2018-02-25" }],
    ["リミックス", { disambiguation: "Club Remix" }],
    ["カラオケ", { disambiguation: "カラオケ" }],
    ["短縮版", { disambiguation: "TV size" }],
    ["ライブ作品だけに収録", { releases: [LIVE] }],
    ["リミックス集だけに収録", { releases: [buildRelease({ secondaryTypes: ["Remix"] })] }],
    ["題名がライブの作品だけに収録", { releases: [buildRelease({ title: "LIVE 2018" })] }],
    ["公式の作品がない", { releases: [buildRelease({ status: "Bootleg" })] }],
    ["作品がない", { releases: undefined }],
    ["ID にパスを含む", { releases: [buildRelease({ id: `../${SINGLE_ID}` })] }],
    ["ID の後に別の URL が続く", { releases: [buildRelease({ id: `${SINGLE_ID}/@evil.test` })] }],
  ])("%s録音は採用せず、画像も確認しない", async (_, overrides) => {
    respond({ recordings: [buildRecording(overrides)] });

    expect(await lookup(TRACK)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("条件に合う録音が複数あれば採用しない", async () => {
    respond({ recordings: [buildRecording(), buildRecording({ releases: [ALBUM] })] });

    expect(await lookup(TRACK)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("再生時間が不明でも、ライブ録音を除いて 1 件に決まれば採用する", async () => {
    respond({
      recordings: [buildRecording(), buildRecording({ length: 278_000, releases: [LIVE] })],
    });

    expect(await lookup({ ...TRACK, durationMs: null })).toBe(coverUrl(SINGLE_ID));
  });

  it("「ラブライブ！」の作品をライブ録音とみなさない", async () => {
    respond({
      recordings: [
        buildRecording({
          releases: [buildRelease({ title: "ラブライブ！ Love Live! Best Album" })],
        }),
      ],
    });

    expect(await lookup(TRACK)).toBe(coverUrl(SINGLE_ID));
  });

  it("曲名自体が別版を表すなら、同じ種類の録音を採用する", async () => {
    const title = `${TRACK.title} (Live)`;
    respond({ recordings: [buildRecording({ title, disambiguation: "live", releases: [LIVE] })] });

    expect(await lookup({ ...TRACK, title })).toBe(coverUrl(LIVE_ID));
  });

  it.each([
    404,
    503,
    new DOMException("timeout", "TimeoutError"),
  ])("シングルの画像が %s なら、アルバムの画像を使う", async (failure) => {
    respond({ recordings: [buildRecording()], covers: { [SINGLE_ID]: failure } });

    expect(await lookup(TRACK)).toBe(coverUrl(ALBUM_ID));
  });

  it("画像の確認は 2 作品までにする", async () => {
    const third = buildRelease({ id: LIVE_ID, title: "Best", type: "Album" });
    respond({
      recordings: [buildRecording({ releases: [SINGLE, SINGLE, ALBUM, third] })],
      covers: { [SINGLE_ID]: 404, [ALBUM_ID]: 404 },
    });

    expect(await lookup(TRACK)).toBeNull();
    expect(requestedUrls().slice(1).map(String)).toEqual([coverUrl(SINGLE_ID), coverUrl(ALBUM_ID)]);
  });

  it("画像の確認に障害があり、ほかの画像もなければ例外にする", async () => {
    respond({
      recordings: [buildRecording()],
      covers: { [SINGLE_ID]: new Error("secret detail"), [ALBUM_ID]: 404 },
    });

    await expect(lookup(TRACK)).rejects.toThrow(/^Cover Art Archive lookup failed$/);
  });

  it.each([
    ["時間切れ", () => Promise.reject(new DOMException(TRACK.title, "TimeoutError"))],
    ["利用制限", () => Promise.resolve(new Response(null, { status: 503 }))],
    ["壊れた JSON", () => Promise.resolve(new Response(TRACK.title))],
    ["想定外の形", () => Promise.resolve(Response.json({ error: TRACK.title }))],
  ])("検索の%sは、曲名を含まない例外にする", async (_, reply) => {
    fetchMock.mockImplementation(reply);

    const error = await lookup(TRACK).catch((cause: unknown) => cause);
    expect(error).toEqual(new Error("MusicBrainz search failed"));
    expect((error as Error).cause).toBeUndefined();
  });

  it("検索の開始を 1 秒以上空け、待ちが長くなる分は通信せずに失敗させる", async () => {
    respond({ recordings: [] });
    const startedAt: number[] = [];
    const reply = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((...args) => {
      startedAt.push(performance.now());
      return reply(...args);
    });

    const accepted = [lookup(TRACK), lookup(TRACK), lookup(TRACK)];
    await expect(lookup(TRACK)).rejects.toThrow("MusicBrainz search is busy");
    await vi.advanceTimersByTimeAsync(5_000);

    expect(await Promise.all(accepted)).toEqual([null, null, null]);
    expect(startedAt).toHaveLength(3);
    expect(startedAt[1] - startedAt[0]).toBeGreaterThanOrEqual(1_000);
    expect(startedAt[2] - startedAt[1]).toBeGreaterThanOrEqual(1_000);
  });
});
