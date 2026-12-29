import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TRACK = { title: "Ame (A)", artist: "Sample Artist", durationMs: 200_000 as number | null };
const ARTWORK = buildArtworkUrl("single");
const ITUNES_URL = "https://itunes.apple.com/jp/album/ame-a/1001?i=2001&app=itunes";

function buildArtworkUrl(name: string) {
  return `https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/aa/bb/cc/${name}.jpg/100x100bb.jpg`;
}

function buildSong(overrides: Record<string, unknown> = {}) {
  return {
    wrapperType: "track",
    kind: "song",
    artistId: 3001,
    collectionId: 1001,
    trackId: 2001,
    artistName: "Sample Artist",
    collectionName: "Ame(A) - Single",
    trackName: "Ame(A)",
    trackViewUrl: "https://music.apple.com/jp/album/ame-a/1001?i=2001&uo=4",
    previewUrl: "https://audio-ssl.itunes.apple.com/preview.m4a",
    artworkUrl100: ARTWORK,
    trackPrice: 255,
    currency: "JPY",
    trackTimeMillis: 200_500,
    ...overrides,
  };
}

function buildAlbumSong(overrides: Record<string, unknown> = {}) {
  return buildSong({
    collectionId: 1002,
    trackId: 2002,
    collectionName: "First Album",
    trackViewUrl: "https://music.apple.com/jp/album/ame-a/1002?i=2002&uo=4",
    artworkUrl100: buildArtworkUrl("album"),
    ...overrides,
  });
}

const fetchMock = vi.fn<typeof fetch>();
let lookup: typeof import("./itunes-artwork").lookupItunesArtwork;

function respond(...results: unknown[]) {
  fetchMock.mockImplementation(async () => Response.json({ resultCount: results.length, results }));
}

beforeEach(async () => {
  vi.resetModules();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  ({ lookupItunesArtwork: lookup } = await import("./itunes-artwork"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("検索", () => {
  it("整形した曲名と名義だけを日本のストアに送り、画像と購入用の URL だけを返す", async () => {
    respond(buildSong());

    await expect(
      lookup({
        title: "[MV] Ame (A) / Sample Artist",
        artist: "Sample Artist - Topic",
        durationMs: 200_000,
      }),
    ).resolves.toEqual({ url: ARTWORK, itunesUrl: ITUNES_URL });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.origin + url.pathname).toBe("https://itunes.apple.com/search");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      term: "Ame (A) Sample Artist",
      country: "JP",
      media: "music",
      entity: "song",
      limit: "50",
      lang: "en_us",
    });
  });

  it("日本語を含む曲は日本語の表記で検索する", async () => {
    respond();
    await expect(lookup({ ...TRACK, title: "雨" })).resolves.toBeNull();
    expect(new URL(String(fetchMock.mock.calls[0][0])).searchParams.get("lang")).toBe("ja_jp");
  });

  it.each([
    { name: "尺", track: { ...TRACK, durationMs: null } },
    { name: "曲名", track: { ...TRACK, title: " " } },
    { name: "名義", track: { ...TRACK, artist: " " } },
  ])("$name が無い曲は検索しない", async ({ track }) => {
    respond(buildSong());
    await expect(lookup(track)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("一致の判定", () => {
  it.each([
    { name: "全角と大文字", song: { trackName: "ＡＭＥ　（Ａ）", artistName: "SAMPLE　ARTIST" } },
    { name: "尺がちょうど 3 秒差", song: { trackTimeMillis: 203_000 } },
    { name: "ドライブを含む作品名", song: { collectionName: "ドライブ" } },
    { name: "ラブライブ！の作品名", song: { collectionName: "ラブライブ! Collection" } },
  ])("$name は採用する", async ({ song }) => {
    respond(buildSong(song));
    await expect(lookup(TRACK)).resolves.toEqual({ url: ARTWORK, itunesUrl: ITUNES_URL });
  });

  it.each([
    { name: "単曲購入不可", song: { trackPrice: -1 } },
    { name: "価格不明", song: { trackPrice: undefined } },
    { name: "国外の価格", song: { currency: "USD" } },
    { name: "違う曲名", song: { trackName: "Ame (B)" } },
    { name: "客演付きの曲名", song: { trackName: "Ame (A) [feat. Guest]" } },
    { name: "オムニバス盤", song: { collectionArtistName: "Various Artists" } },
    { name: "違う名義", song: { artistName: "Sample Artist & Guest" } },
    { name: "3 秒を超える尺の差", song: { trackTimeMillis: 203_001 } },
    { name: "尺の無い曲", song: { trackTimeMillis: undefined } },
    { name: "ミュージックビデオ", song: { kind: "music-video" } },
    { name: "ライブ盤", song: { collectionName: "LIVE at Tokyo" } },
    { name: "日本語のライブ盤", song: { collectionName: "ワンマンライブ 2024" } },
    { name: "リミックス集", song: { collectionName: "Ame Remixes" } },
    { name: "カラオケ", song: { collectionName: "カラオケ ヒット曲集" } },
    { name: "カバー集", song: { collectionName: "カバーズ・ベスト" } },
    { name: "インスト集", song: { collectionName: "Ame (Instrumental)" } },
    { name: "別バージョン", song: { trackCensoredName: "Ame (A) [Another Version]" } },
  ])("$name は採用しない", async ({ song }) => {
    respond(buildSong(song));
    await expect(lookup(TRACK)).resolves.toBeNull();
  });

  it("ライブ版を聴いたときは、曲名まで一致するライブ版を採用する", async () => {
    respond(buildSong({ trackName: "Ame (Live)", collectionName: "LIVE at Tokyo" }));
    await expect(lookup({ ...TRACK, title: "Ame (Live)" })).resolves.toEqual({
      url: ARTWORK,
      itunesUrl: ITUNES_URL,
    });
  });
});

describe("複数の候補", () => {
  it("オムニバス盤の方が尺が近くても本人名義を使う", async () => {
    respond(
      buildSong({ collectionArtistName: TRACK.artist }),
      buildAlbumSong({ trackTimeMillis: 200000, collectionArtistName: "Various Artists" }),
    );
    await expect(lookup(TRACK)).resolves.toEqual({ url: ARTWORK, itunesUrl: ITUNES_URL });
  });
  it("尺が最も近い作品の画像と URL を組で返す", async () => {
    respond(buildSong(), buildAlbumSong({ trackTimeMillis: 199_900 }));
    await expect(lookup(TRACK)).resolves.toEqual({
      url: buildArtworkUrl("album"),
      itunesUrl: "https://itunes.apple.com/jp/album/ame-a/1002?i=2002&app=itunes",
    });
  });

  it("尺の差が同じで画像が違えば採用しない", async () => {
    respond(buildSong(), buildAlbumSong({ trackTimeMillis: 199_500 }));
    await expect(lookup(TRACK)).resolves.toBeNull();
  });

  it("尺の差が同じでも画像が同じなら採用する", async () => {
    respond(buildSong(), buildAlbumSong({ artworkUrl100: ARTWORK }));
    await expect(lookup(TRACK)).resolves.toEqual({ url: ARTWORK, itunesUrl: ITUNES_URL });
  });

  it("同名の別アーティストが混ざれば採用しない", async () => {
    respond(buildSong(), buildAlbumSong({ artistId: 3002, trackTimeMillis: 202_000 }));
    await expect(lookup(TRACK)).resolves.toBeNull();
  });
});

describe("URL の検証", () => {
  it.each([
    "http://is1-ssl.mzstatic.com/image/thumb/a.jpg/100x100bb.jpg",
    "https://is1-ssl.mzstatic.com.example.com/image/thumb/a.jpg/100x100bb.jpg",
    "https://user@is1-ssl.mzstatic.com/image/thumb/a.jpg/100x100bb.jpg",
    "https://is1-ssl.mzstatic.com:8443/image/thumb/a.jpg/100x100bb.jpg",
    "https://is1-ssl.mzstatic.com/image/thumb/a.jpg/100x100bb.jpg?next=1",
    "https://is1-ssl.mzstatic.com/preview/a.m4a",
    "",
  ])("画像の URL %j は採用しない", async (artworkUrl100) => {
    respond(buildSong({ artworkUrl100 }));
    await expect(lookup(TRACK)).resolves.toBeNull();
  });

  it.each([
    "http://music.apple.com/jp/album/ame-a/1001?i=2001",
    "https://music.apple.com.example.com/jp/album/ame-a/1001?i=2001",
    "https://music.apple.com/us/album/ame-a/1001?i=2001",
    "https://music.apple.com/jp/song/ame-a/2001",
    "https://music.apple.com/jp/album/ame-a/1001",
    "https://music.apple.com/jp/album/ame-a/1001?i=2002",
    "https://music.apple.com/jp/album/ame-a/1001?i=2001&i=2002",
    "https://music.apple.com/jp/album/ame-a/1002?i=2001",
    "",
  ])("曲の URL %j は採用しない", async (trackViewUrl) => {
    respond(buildSong({ trackViewUrl }));
    await expect(lookup(TRACK)).resolves.toBeNull();
  });
});

describe("障害と混雑", () => {
  it.each([403, 429, 500])("HTTP %i は該当なしにせず例外にする", async (status) => {
    fetchMock.mockResolvedValue(Response.json({ results: [] }, { status }));
    await expect(lookup(TRACK)).rejects.toThrow("iTunes search failed");
  });

  it("想定外の応答は例外にする", async () => {
    fetchMock.mockResolvedValue(Response.json({ errorMessage: "invalid" }));
    await expect(lookup(TRACK)).rejects.toThrow("iTunes search failed");
  });

  it("通信の例外に含まれる曲名を外へ出さない", async () => {
    fetchMock.mockRejectedValue(new Error("Ame (A) Sample Artist"));
    const error = await lookup(TRACK).catch((reason: unknown) => reason);
    expect(error).toEqual(new Error("iTunes search failed"));
    expect(error).not.toHaveProperty("cause");
  });

  it("応答が無ければ時間切れで例外にする", async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    const result = expect(lookup(TRACK)).rejects.toThrow("iTunes search failed");
    controller.abort();
    await result;
  });

  it("1 分の上限に達したら待たずに例外にし、時間が過ぎれば再開する", async () => {
    vi.useFakeTimers();
    respond(buildSong());
    for (let count = 0; count < 18; count += 1) await lookup(TRACK);

    await expect(lookup(TRACK)).rejects.toThrow("iTunes search is busy");
    expect(fetchMock).toHaveBeenCalledTimes(18);

    vi.advanceTimersByTime(60_000);
    await expect(lookup(TRACK)).resolves.toEqual({ url: ARTWORK, itunesUrl: ITUNES_URL });
    expect(fetchMock).toHaveBeenCalledTimes(19);
  });
});

describe("動画と同名のシングル", () => {
  it.each([
    185000, 215000,
  ])("別の収録盤でも長さを確認できたら15秒差まで同名シングルを選ぶ (%i)", async (trackTimeMillis) => {
    respond(
      buildSong({ trackTimeMillis }),
      buildAlbumSong({ trackTimeMillis: trackTimeMillis === 185000 ? 186000 : 214000 }),
    );
    await expect(lookup(TRACK)).resolves.toEqual({ url: ARTWORK, itunesUrl: ITUNES_URL });
  });
  it.each([
    { name: "15秒を超える", ms: 215001, other: 215002 },
    { name: "盤ごとの長さが違う", ms: 210000, other: 206000 },
    { name: "別の歌手の同名曲", ms: 210000, other: 209000, extra: { artistId: 5001 } },
    {
      name: "別の収録盤がライブ版",
      ms: 210000,
      other: 209000,
      extra: { collectionName: "Live in Tokyo" },
    },
    { name: "同一盤の重複", ms: 210000, other: 209000, extra: { collectionId: 1001 } },
  ])("$name の場合は採用しない", async ({ ms, other, extra }) => {
    respond(
      buildSong({ trackTimeMillis: ms }),
      buildAlbumSong({ trackTimeMillis: other, ...extra }),
    );
    await expect(lookup(TRACK)).resolves.toBeNull();
  });
});

describe("複数名義の作品", () => {
  it.each([
    {
      collectionName: "Game Original Soundtrack Vol.4",
      collectionArtistName: "First、Sample Artist、Last",
    },
    { collectionName: "Animation Master 03 Ame (A)", collectionArtistName: "Various Artists" },
  ])("本人名義の盤がなく、曲と作品の対応を確認できる $collectionName を採用する", async (album) => {
    respond(buildSong(album));
    await expect(lookup(TRACK)).resolves.toEqual({ url: ARTWORK, itunesUrl: ITUNES_URL });
  });
  it.each([
    {
      collectionName: "Game Original Soundtrack Vol.4",
      collectionArtistName: "Other Sample Artist、Last",
    },
    { collectionName: "Best of Ame (A) 2026", collectionArtistName: "Various Artists" },
    {
      collectionName: "Animation Master 03 Ame (A)",
      collectionArtistName: "Various Artists",
      trackTimeMillis: 204000,
    },
  ])("作品や名義、長さが合わない $collectionName は採用しない", async (album) => {
    respond(buildSong(album));
    await expect(lookup(TRACK)).resolves.toBeNull();
  });
});
