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
    if (url.host === "musicbrainz.org") {
      const limit = Number(url.searchParams.get("limit"));
      return Response.json({ recordings: recordings.slice(0, limit) });
    }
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
      limit: "25",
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
    ["長さの差が 3 秒を超える", { length: 282_533 + 3_001 }],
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

  it("ライブ録音が前に多く並んでいても、1 回の検索で目的の録音を見つける", async () => {
    const lives = Array.from({ length: 24 }, () => buildRecording({ releases: [LIVE] }));
    respond({ recordings: [...lives, buildRecording()] });

    expect(await lookup(TRACK)).toBe(coverUrl(SINGLE_ID));
    expect(fetchMock).toHaveBeenCalledTimes(2);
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

  it("作品名が Love で終わっていても、種別が Live の作品は採用しない", async () => {
    const live = buildRelease({ title: "First Love", type: "Album", secondaryTypes: ["Live"] });
    respond({ recordings: [buildRecording({ releases: [live] })] });

    expect(await lookup(TRACK)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    "Take Five",
    "Take On Me",
    "One Size Fits All",
    "Cut to the Feeling",
    "The Final Cut",
  ])("一般的な作品名「%s」を別版とみなさない", async (title) => {
    respond({ recordings: [buildRecording({ releases: [buildRelease({ title })] })] });

    expect(await lookup(TRACK)).toBe(coverUrl(SINGLE_ID));
  });

  it.each([
    "Take 2",
    "From THE FIRST TAKE",
    "TV Size",
    "TV-size",
    "Director's Cut",
    "Director’s Cut",
    "Radio Cut",
  ])("作品名か録音の補足が別版を表す「%s」なら採用しない", async (label) => {
    const release = buildRelease({ title: `${TRACK.title} (${label})` });
    for (const overrides of [{ releases: [release] }, { disambiguation: label }]) {
      respond({ recordings: [buildRecording(overrides)] });
      const result = lookup(TRACK);
      await vi.runAllTimersAsync();
      expect(await result).toBeNull();
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("曲名が TV サイズなら、同じ種類の別の表記も採用する", async () => {
    const title = `${TRACK.title} (TV Size)`;
    respond({ recordings: [buildRecording({ title, disambiguation: "TV edit" })] });

    expect(await lookup({ ...TRACK, title })).toBe(coverUrl(SINGLE_ID));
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
    const startedAt: number[] = [];
    fetchMock.mockImplementation(async () => {
      startedAt.push(performance.now());
      return Response.json({ recordings: [] });
    });

    const accepted = [lookup(TRACK), lookup(TRACK), lookup(TRACK)];
    await expect(lookup(TRACK)).rejects.toThrow("MusicBrainz search is busy");
    await vi.advanceTimersByTimeAsync(5_000);

    expect(await Promise.all(accepted)).toEqual([null, null, null]);
    expect(startedAt).toHaveLength(3);
    expect(startedAt[1] - startedAt[0]).toBeGreaterThanOrEqual(1_000);
    expect(startedAt[2] - startedAt[1]).toBeGreaterThanOrEqual(1_000);
  });

  describe("検索が混雑しているとき", () => {
    const RESPONSE_MS = 300;
    let startedAt: number[];

    /** 応答を順に返し、尽きたら最後の応答を繰り返す。 */
    function replyInOrder(...replies: (() => Response)[]) {
      startedAt = [];
      fetchMock.mockImplementation(async (input) => {
        if (new URL(String(input)).host !== "musicbrainz.org") {
          return new Response(null, { status: 307 });
        }
        const reply = replies[Math.min(startedAt.length, replies.length - 1)];
        startedAt.push(performance.now());
        await new Promise((resolve) => setTimeout(resolve, RESPONSE_MS));
        return reply();
      });
    }

    function busy({ status = 503, retryAfter }: { status?: number; retryAfter?: string }) {
      return () =>
        new Response(null, {
          status,
          headers: retryAfter === undefined ? {} : { "Retry-After": retryAfter },
        });
    }

    const found = () => Response.json({ recordings: [buildRecording()] });

    it.each([
      [503, "1", 1_000],
      [503, "2", 2_000],
      [429, "1", 1_000],
    ])("HTTP %i で Retry-After が %s 秒なら、応答からその時間を空けて 1 回だけ再試行する", async (status, retryAfter, delayMs) => {
      replyInOrder(busy({ status, retryAfter }), found);

      const result = lookup(TRACK);
      await vi.advanceTimersByTimeAsync(RESPONSE_MS + delayMs - 1);
      expect(startedAt).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1 + RESPONSE_MS);

      expect(await result).toBe(coverUrl(SINGLE_ID));
      expect(startedAt).toHaveLength(2);
    });

    it("再試行も混雑していたら、それ以上は試さず例外にする", async () => {
      replyInOrder(busy({ retryAfter: "1" }));

      const rejected = expect(lookup(TRACK)).rejects.toThrow(/^MusicBrainz search failed$/);
      await vi.advanceTimersByTimeAsync(60_000);

      await rejected;
      expect(startedAt).toHaveLength(2);
    });

    it("再試行も、ほかの検索と 1 秒以上空ける", async () => {
      replyInOrder(busy({ retryAfter: "1" }), found);

      const results = [lookup(TRACK), lookup(TRACK)];
      // 再試行の順番が決まった後、待ちの上限に収まる時点で次の検索を始める
      await vi.advanceTimersByTimeAsync(1_000);
      results.push(lookup(TRACK));
      await vi.advanceTimersByTimeAsync(10_000);

      expect(await Promise.all(results)).toEqual(Array(3).fill(coverUrl(SINGLE_ID)));
      expect(startedAt).toHaveLength(4);
      for (const [index, time] of startedAt.slice(1).entries()) {
        expect(time - startedAt[index]).toBeGreaterThanOrEqual(1_000);
      }
    });

    it("順番待ちが長く再試行が遅れるなら、待たずに例外にする", async () => {
      replyInOrder(busy({ retryAfter: "1" }), found);

      const rejected = expect(lookup(TRACK)).rejects.toThrow(/^MusicBrainz search failed$/);
      const queued = [lookup(TRACK), lookup(TRACK)];
      await vi.advanceTimersByTimeAsync(RESPONSE_MS);
      await rejected;
      await vi.advanceTimersByTimeAsync(10_000);

      expect(await Promise.all(queued)).toEqual(Array(2).fill(coverUrl(SINGLE_ID)));
      expect(startedAt).toHaveLength(3);
    });

    it.each([
      ["Retry-After がない 503", { status: 503 }],
      ["Retry-After が 0 秒", { retryAfter: "0" }],
      ["Retry-After が 3 秒", { retryAfter: "3" }],
      ["Retry-After が 60 秒", { retryAfter: "60" }],
      ["Retry-After が負", { retryAfter: "-1" }],
      ["Retry-After が小数", { retryAfter: "1.5" }],
      ["Retry-After が数値でない", { retryAfter: "soon" }],
      ["Retry-After が日時", { retryAfter: "Tue, 29 Dec 2026 00:00:01 GMT" }],
      ["HTTP 400", { status: 400, retryAfter: "1" }],
      ["HTTP 500", { status: 500, retryAfter: "1" }],
    ])("%sなら再試行しない", async (_, reply) => {
      replyInOrder(busy(reply), found);

      const rejected = expect(lookup(TRACK)).rejects.toThrow(/^MusicBrainz search failed$/);
      await vi.advanceTimersByTimeAsync(120_000);

      await rejected;
      expect(startedAt).toHaveLength(1);
    });

    it("時間切れは再試行しない", async () => {
      fetchMock.mockRejectedValue(new DOMException("timeout", "TimeoutError"));

      await expect(lookup(TRACK)).rejects.toThrow(/^MusicBrainz search failed$/);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});
