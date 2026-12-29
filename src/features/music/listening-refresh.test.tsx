import { act, fireEvent, render, screen } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HomeListening } from "@/features/music/home-listening/home-listening";
import type {
  ListeningNow,
  ListeningRanking,
} from "@/features/music/listening-summary/listening-summary";
import { MusicView } from "@/features/music/music-view/music-view";

const track = { title: "夜の歌", artist: "Example" };
const covered = { ...track, artworkUrl: "/covers/night.jpg" };
const nextCovered = { title: "朝の歌", artist: "Example", artworkUrl: "/covers/morning.jpg" };

const findMusicPageLink = () => screen.queryByRole("link", { name: /音楽ページへ/ });
const getSongLink = (name: string | RegExp) => screen.getByRole("link", { name });

const searchUrl = (query: string) =>
  `https://music.youtube.com/search?q=${encodeURIComponent(query).replaceAll("%20", "+")}`;

let respond: (url: string) => Response;

function summary(overrides: Partial<ListeningNow & ListeningRanking> = {}): Response {
  return Response.json({
    nowPlaying: null,
    recent: [],
    topTracks: [],
    topWorks: [],
    topArtists: [],
    ...overrides,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => respond(url)),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function renderFresh(node: React.ReactNode) {
  const view = render(<SWRConfig value={{ provider: () => new Map() }}>{node}</SWRConfig>);
  await act(() => vi.advanceTimersByTimeAsync(0));
  return view;
}

it("再読み込みせずに次の曲へ変わる", async () => {
  respond = () => summary({ nowPlaying: { ...track, expiresInMs: 180_000 } });
  await renderFresh(<HomeListening />);
  expect(screen.getByText("夜の歌 / Example")).toBeInTheDocument();

  respond = () => summary({ nowPlaying: { ...track, title: "朝の歌", expiresInMs: 180_000 } });
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(screen.getByText("朝の歌 / Example")).toBeInTheDocument();
});

it("更新に失敗し続けても、期限が過ぎた再生中は消える", async () => {
  respond = () => summary({ nowPlaying: { ...track, expiresInMs: 40_000 } });
  await renderFresh(<HomeListening />);
  respond = () => new Response(null, { status: 503 });

  await act(() => vi.advanceTimersByTimeAsync(35_000));
  expect(screen.getByText("直近の再生")).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(screen.queryByText("直近の再生")).not.toBeInTheDocument();
  expect(screen.queryByText("夜の歌 / Example")).not.toBeInTheDocument();
});

it("再生位置が届かない曲は開始しか分からないので、ホームでも音楽ページでも再生中とは言い切らない", async () => {
  respond = () => summary({ nowPlaying: { ...track, expiresInMs: 180_000 } });
  const { container } = await renderFresh(
    <>
      <HomeListening />
      <MusicView />
    </>,
  );
  expect(findMusicPageLink()).toHaveTextContent(/^直近の再生$/);
  expect(screen.getByText("夜の歌 / Example")).toBeInTheDocument();
  const section = screen.getByRole("heading", { name: "直近の再生" }).closest("section");
  expect(section).toHaveTextContent("夜の歌Example");
  expect(container).not.toHaveTextContent("再生中");
});

const playback = { positionMs: 60_000, durationMs: 200_000, speed: 1 };

it("再生位置まで届く曲は、ホームでも音楽ページでも再生中と示し、位置は音楽ページだけに出す", async () => {
  respond = () => summary({ nowPlaying: { ...track, playback, expiresInMs: 75_000 } });
  const home = await renderFresh(<HomeListening />);
  expect(home.container).toHaveTextContent(/^再生中夜の歌 \/ Example$/);
  expect(findMusicPageLink()).toHaveTextContent(/^再生中$/);
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  home.unmount();

  await renderFresh(<MusicView />);
  expect(screen.getByRole("heading", { name: "再生中" })).toBeInTheDocument();
  expect(screen.queryByText("直近の再生")).not.toBeInTheDocument();
  const bar = screen.getByRole("progressbar", { name: "再生位置" });
  expect(bar).toHaveAttribute("aria-valuetext", "1:00 / 3:20");
  expect(bar).toHaveAttribute("value", "60000");
  expect(bar).toHaveAttribute("max", "200000");
});

it("位置は取得を増やさず再生速度に合わせて進み、曲の長さで止まる", async () => {
  const fast = { positionMs: 190_000, durationMs: 200_000, speed: 2 };
  respond = () => summary({ nowPlaying: { ...track, playback: fast, expiresInMs: 75_000 } });
  await renderFresh(<MusicView />);
  const requests = vi.mocked(fetch).mock.calls.length;

  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "3:16 / 3:20");
  expect(fetch).toHaveBeenCalledTimes(requests);

  respond = () => new Response(null, { status: 503 });
  await act(() => vi.advanceTimersByTimeAsync(7_000));
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "3:20 / 3:20");
});

it("次の応答が届いたら、その位置に合わせ直す", async () => {
  respond = () => summary({ nowPlaying: { ...track, playback, expiresInMs: 75_000 } });
  await renderFresh(<MusicView />);

  const rewound = { ...playback, positionMs: 10_000 };
  respond = () => summary({ nowPlaying: { ...track, playback: rewound, expiresInMs: 75_000 } });
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "0:10 / 3:20");
});

it("端末の時計が戻っても、位置は飛ばず、期限どおりに消えて次の曲も出る", async () => {
  respond = () => summary({ nowPlaying: { ...track, playback, expiresInMs: 3_000 } });
  await renderFresh(<MusicView />);

  vi.setSystemTime(Date.now() - 3_600_000);
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "1:02 / 3:20");
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(screen.queryByText("夜の歌")).not.toBeInTheDocument();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();

  const next = { ...track, title: "朝の歌", playback, expiresInMs: 75_000 };
  respond = () => summary({ nowPlaying: next });
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(screen.getByText("朝の歌")).toBeInTheDocument();
});

it("取得に失敗し続けても、位置は手元で進み、期限が来たら曲ごと消える", async () => {
  respond = () => summary({ nowPlaying: { ...track, playback, expiresInMs: 75_000 } });
  await renderFresh(<MusicView />);
  respond = () => new Response(null, { status: 503 });

  await act(() => vi.advanceTimersByTimeAsync(74_000));
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "2:14 / 3:20");
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(screen.queryByText("夜の歌")).not.toBeInTheDocument();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
});

it("曲の長さが不明なら経過時間だけ、位置が不明ならどちらも出さない", async () => {
  const endless = { positionMs: 3_723_000, durationMs: null, speed: 1 };
  respond = () => summary({ nowPlaying: { ...track, playback: endless, expiresInMs: 75_000 } });
  const view = await renderFresh(<MusicView />);
  expect(screen.getByText("1:02:03")).toBeInTheDocument();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  view.unmount();

  const unknown = { ...playback, positionMs: null };
  respond = () => summary({ nowPlaying: { ...track, playback: unknown, expiresInMs: 75_000 } });
  await renderFresh(<MusicView />);
  expect(screen.getByRole("heading", { name: "再生中" }).closest("section")).toHaveTextContent(
    /^再生中夜の歌Example$/,
  );
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
});

it("停止が届いたら、期限を待たずに次の取得で消える", async () => {
  respond = () => summary({ nowPlaying: { ...track, expiresInMs: 180_000 } });
  await renderFresh(
    <>
      <HomeListening />
      <MusicView />
    </>,
  );
  expect(screen.getAllByText("直近の再生")).toHaveLength(2);

  respond = () => summary();
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(screen.queryByText("直近の再生")).not.toBeInTheDocument();
  expect(screen.queryByText(/夜の歌/)).not.toBeInTheDocument();
});

it("取得できないとき、ホームには何も出さない", async () => {
  respond = () => new Response(null, { status: 503 });
  const { container } = await renderFresh(<HomeListening />);
  expect(container).toHaveTextContent("");
});

it("切り替えた期間を取得できないとき、前の期間の順位を見せない", async () => {
  respond = (url) =>
    !url.endsWith("30d")
      ? summary({ topTracks: [{ title: "夜の歌", artist: "Example", count: 3 }] })
      : new Response(null, { status: 503 });
  await renderFresh(<MusicView />);
  expect(screen.getByText("3回")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "30日" }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.queryByText("3回")).not.toBeInTheDocument();
  expect(
    screen.getByText("ランキングを取得できませんでした。しばらくしてから再読み込みしてください。"),
  ).toBeInTheDocument();
});

it("再生履歴の取得だけに失敗したときも、取得できたランキングを残す", async () => {
  respond = (url) =>
    url.includes("view=now")
      ? new Response(null, { status: 503 })
      : summary({ topTracks: [{ ...track, count: 3 }] });
  await renderFresh(<MusicView />);
  expect(screen.getByText("3回")).toBeInTheDocument();
  expect(
    screen.getByText("再生履歴を取得できませんでした。しばらくしてから再読み込みしてください。"),
  ).toBeInTheDocument();
});

it("同じ日に 2 回聴いた同じ曲を、両方とも並べる", async () => {
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  const listen = { ...track, listenedOn: "2026-12-28" };
  respond = () => summary({ recent: [listen, listen] });
  await renderFresh(<MusicView />);

  expect(screen.getAllByText("2026/12/28")).toHaveLength(2);
  expect(consoleError).not.toHaveBeenCalled();
  consoleError.mockRestore();
});

it("ホームのジャケットが読み込めなくても曲とリンクは残り、次の曲のジャケットに変わる", async () => {
  respond = () => summary({ nowPlaying: { ...covered, expiresInMs: 180_000 } });
  const { container } = await renderFresh(<HomeListening />);
  fireEvent.error(container.querySelector("img") as HTMLImageElement);
  expect(container.querySelector("img")).toBeNull();
  expect(findMusicPageLink()).toHaveAttribute("href", "/music");
  expect(getSongLink(/^夜の歌 \/ Example /)).toHaveAttribute("href", searchUrl("夜の歌 Example"));

  respond = () => summary({ nowPlaying: { ...nextCovered, expiresInMs: 180_000 } });
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(container.querySelector("img")).toHaveAttribute("src", "/covers/morning.jpg");
});

it("直近の再生がなければ、最近聴いた曲のジャケットをホームに出す", async () => {
  respond = () => summary({ recent: [{ ...covered, listenedOn: "2026-12-28" }] });
  const { container } = await renderFresh(<HomeListening />);
  expect(screen.getByText("最近聴いた曲")).toBeInTheDocument();
  expect(container.querySelector("img")).toHaveAttribute("src", "/covers/night.jpg");
});

it("音楽ページでは、曲の行だけにジャケットを付ける", async () => {
  respond = () =>
    summary({
      nowPlaying: { ...covered, expiresInMs: 180_000 },
      recent: [{ ...nextCovered, listenedOn: "2026-12-28" }],
      topTracks: [{ ...covered, count: 3 }],
      topWorks: [{ ...covered, count: 3, recordingCount: 1 }],
      topArtists: [{ artist: "Example", count: 4 }],
    });
  const { container } = await renderFresh(<MusicView />);

  const covers = [...container.querySelectorAll("img")].map((image) => image.getAttribute("src"));
  expect(covers).toEqual(["/covers/night.jpg", "/covers/night.jpg", "/covers/morning.jpg"]);
  const artistRow = screen.getByText("4回").closest("li");
  expect(artistRow?.querySelector("img, svg")).toBeNull();
});

const phoneArtworkUrl = "/api/music/artwork/11111111-1111-4111-8111-111111111111";
const nextPhoneArtworkUrl = "/api/music/artwork/22222222-2222-4222-8222-222222222222";

it.each([
  { page: "ホーム", View: HomeListening, view: "home" },
  { page: "音楽ページ", View: MusicView, view: "now" },
])("$pageの再生中のジャケットは、遅れて届けば現れ、曲が変われば残らず、取り下げれば消える", async ({
  View,
  view,
}) => {
  const respondPlaying = (playing: { title: string; artist: string; artworkUrl?: string }) => {
    respond = () => summary({ nowPlaying: { ...playing, playback, expiresInMs: 75_000 } });
  };
  const countRequests = () =>
    vi.mocked(fetch).mock.calls.filter(([url]) => url === `/api/music?view=${view}`).length;
  const nextTrack = { ...track, title: "朝の歌" };

  respondPlaying(track);
  const { container } = await renderFresh(<View />);
  const findCover = () => container.querySelector("img");
  expect(findCover()).toBeNull();

  respondPlaying({ ...track, artworkUrl: phoneArtworkUrl });
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(findCover()).toHaveAttribute("src", phoneArtworkUrl);
  expect(findCover()).toHaveAttribute("loading", "eager");

  respondPlaying(nextTrack);
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(container).toHaveTextContent("朝の歌");
  expect(findCover()).toBeNull();

  respondPlaying({ ...nextTrack, artworkUrl: nextPhoneArtworkUrl });
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(findCover()).toHaveAttribute("src", nextPhoneArtworkUrl);

  respondPlaying(nextTrack);
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(container).toHaveTextContent("朝の歌");
  expect(findCover()).toBeNull();
  expect(countRequests()).toBe(5);
});

it("再生中のジャケットを読み込めなくても、同じ曲に別の画像が届けば読み直す", async () => {
  const playing = { ...track, playback, expiresInMs: 75_000 };
  respond = () => summary({ nowPlaying: { ...playing, artworkUrl: phoneArtworkUrl } });
  const { container } = await renderFresh(<MusicView />);
  fireEvent.error(container.querySelector("img") as HTMLImageElement);
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByRole("progressbar")).toBeInTheDocument();

  respond = () => summary({ nowPlaying: { ...playing, artworkUrl: nextPhoneArtworkUrl } });
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(container.querySelector("img")).toHaveAttribute("src", nextPhoneArtworkUrl);
});

it("公開停止を検知したら開いているホームと音楽ページから曲と順位を消す", async () => {
  respond = () =>
    summary({
      nowPlaying: { ...covered, playback, expiresInMs: 75_000 },
      recent: [{ ...nextCovered, listenedOn: "2026-12-28" }],
      topTracks: [{ ...covered, count: 3 }],
      topWorks: [{ ...covered, count: 3, recordingCount: 1 }],
      topArtists: [{ artist: "Example", count: 4 }],
    });
  const { container } = await renderFresh(
    <>
      <HomeListening />
      <MusicView />
    </>,
  );
  expect(findMusicPageLink()).toHaveAttribute("href", "/music");
  expect(screen.getAllByRole("link", { name: /^夜の歌 \/ Example / })).toHaveLength(3);
  expect(screen.getByText("3回")).toBeInTheDocument();
  expect(screen.getByText("朝の歌")).toBeInTheDocument();

  respond = () => new Response(null, { status: 404 });
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(container).not.toHaveTextContent(/夜の歌|朝の歌|Example|3回|4回/);
  expect(container.querySelector("img, progress")).toBeNull();
});

it("楽曲別に切り替えると、合算した回数と音源数を出し、アーティストの順位は残す", async () => {
  const cover = { originalTitle: "夜の歌", originalArtist: "Original" };
  const coverTrack = { title: "夜の歌", artist: "Singer", cover };
  respond = () =>
    summary({
      topTracks: [
        { ...track, artist: "Original", count: 3 },
        { ...coverTrack, count: 2 },
      ],
      topWorks: [
        { ...coverTrack, count: 5, recordingCount: 2 },
        { title: "朝の歌", artist: "Example", count: 1, recordingCount: 1 },
      ],
      topArtists: [{ artist: "Original", count: 9 }],
    });
  await renderFresh(<MusicView />);

  const byRecording = screen.getByRole("button", { name: "音源別" });
  const byWork = screen.getByRole("button", { name: "楽曲別" });
  expect(byRecording).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("3回")).toBeInTheDocument();
  expect(screen.getByText("2回")).toBeInTheDocument();
  expect(screen.queryByText(/\d音源/)).not.toBeInTheDocument();

  fireEvent.click(byWork);
  expect(byWork).toHaveAttribute("aria-pressed", "true");
  expect(byRecording).toHaveAttribute("aria-pressed", "false");
  expect(screen.queryByText("3回")).not.toBeInTheDocument();
  expect(screen.getByText("5回").closest("li")).toHaveTextContent(
    "夜の歌 カバーSinger原曲 Original5回2音源",
  );
  expect(screen.getByText("1回").closest("li")).toHaveTextContent("朝の歌Example1回");
  expect(screen.queryByText("1音源")).not.toBeInTheDocument();
  expect(screen.getByText("9回")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "30日" }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByRole("button", { name: "楽曲別" })).toHaveAttribute("aria-pressed", "true");
});

it("カバーは歌った人と原曲を分けて示し、原曲が不明なら推測で補わない", async () => {
  const verified = {
    title: "Night Song",
    artist: "Singer",
    cover: { originalTitle: "夜の歌", originalArtist: "Original" },
  };
  const unverified = { title: "朝の歌", artist: "Singer", cover: null };
  respond = () =>
    summary({
      nowPlaying: { ...verified, expiresInMs: 180_000 },
      recent: [
        { ...unverified, listenedOn: "2026-12-28" },
        { ...track, listenedOn: "2026-12-27" },
      ],
      topTracks: [{ ...verified, count: 3 }],
    });
  await renderFresh(<MusicView />);

  expect(screen.getAllByText("原曲 夜の歌 / Original")).toHaveLength(2);
  expect(screen.getByText("2026/12/28").closest("li")).toHaveTextContent(
    /^朝の歌 カバーSinger2026\/12\/28$/,
  );
  expect(screen.getByText("2026/12/27").closest("li")).toHaveTextContent(
    /^夜の歌Example2026\/12\/27$/,
  );
});

it("ホームではカバーとだけ示し、通常の曲には付けない", async () => {
  const cover = { originalTitle: "夜の歌", originalArtist: "Original" };
  respond = () => summary({ nowPlaying: { ...track, cover, expiresInMs: 180_000 } });
  const { container } = await renderFresh(<HomeListening />);
  expect(container).toHaveTextContent(/^直近の再生夜の歌 \/ Exampleカバー$/);
  expect(screen.queryByText(/Original/)).not.toBeInTheDocument();

  respond = () => summary({ nowPlaying: { ...track, cover: null, expiresInMs: 180_000 } });
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(screen.getByText("カバー")).toBeInTheDocument();

  respond = () => summary({ nowPlaying: { ...track, expiresInMs: 180_000 } });
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(screen.queryByText("カバー")).not.toBeInTheDocument();
});

const youtubeTrack = { ...track, video: { provider: "youtube", id: "dQw4w9WgXcQ" } } as const;
const niconicoTrack = {
  title: "朝の歌",
  artist: "Example",
  video: { provider: "niconico", id: "sm9" },
} as const;

it("ホームの曲名は曲に合う外部ページを新しいタブで開き、曲が変われば行き先も変わる", async () => {
  respond = () => summary({ nowPlaying: { ...youtubeTrack, expiresInMs: 180_000 } });
  await renderFresh(<HomeListening />);
  const youtube = getSongLink("夜の歌 / Example を YouTube で聴く（新しいタブで開く）");
  expect(youtube).toHaveAttribute("href", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  expect(youtube).toHaveAttribute("target", "_blank");
  expect(youtube).toHaveAttribute("rel", "noopener noreferrer");
  expect(findMusicPageLink()).toHaveAttribute("href", "/music");

  respond = () => summary({ nowPlaying: { ...niconicoTrack, expiresInMs: 180_000 } });
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(getSongLink("朝の歌 / Example を ニコニコ動画で聴く（新しいタブで開く）")).toHaveAttribute(
    "href",
    "https://www.nicovideo.jp/watch/sm9",
  );

  respond = () => summary({ nowPlaying: { ...track, expiresInMs: 180_000 } });
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(
    getSongLink("夜の歌 / Example を YouTube Music で検索（新しいタブで開く）"),
  ).toHaveAttribute(
    "href",
    "https://music.youtube.com/search?q=%E5%A4%9C%E3%81%AE%E6%AD%8C+Example",
  );
  expect(screen.getAllByRole("link")).toHaveLength(2);
});

it("検索では記号を含む曲名も途切れず、カバーは原曲ではなく歌った人で探す", async () => {
  const cover = { originalTitle: "原曲名", originalArtist: "Original" };
  const listen = { title: "夜&朝 #1 100%+? =歌", artist: "歌い手/Singer", cover };
  respond = () => summary({ recent: [{ ...listen, listenedOn: "2026-12-28" }] });
  await renderFresh(<MusicView />);

  const url = new URL(getSongLink(/YouTube Music で検索/).getAttribute("href") ?? "");
  expect(url.origin + url.pathname).toBe("https://music.youtube.com/search");
  expect([...url.searchParams]).toEqual([["q", "夜&朝 #1 100%+? =歌 歌い手/Singer"]]);
  expect(url.hash).toBe("");
});

it("音楽ページでは再生中・最近・両方の順位の曲名だけを外部リンクにする", async () => {
  respond = () =>
    summary({
      nowPlaying: { ...youtubeTrack, playback, expiresInMs: 75_000 },
      recent: [{ ...niconicoTrack, listenedOn: "2026-12-28" }],
      topTracks: [{ ...track, count: 3 }],
      topWorks: [{ ...niconicoTrack, count: 5, recordingCount: 2 }],
      topArtists: [{ artist: "Example", count: 9 }],
    });
  await renderFresh(<MusicView />);
  const listHrefs = () =>
    screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")]);
  const current = ["夜の歌", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"];
  const niconico = ["朝の歌", "https://www.nicovideo.jp/watch/sm9"];

  expect(listHrefs()).toEqual([current, ["夜の歌", searchUrl("夜の歌 Example")], niconico]);
  fireEvent.click(screen.getByRole("button", { name: "楽曲別" }));
  expect(listHrefs()).toEqual([current, niconico, niconico]);
});

const itunesTrack = {
  ...track,
  artworkUrl: "https://is1-ssl.mzstatic.com/image/thumb/night/100x100bb.jpg",
  itunesUrl: "https://music.apple.com/jp/album/night/1?i=2&app=itunes",
};
const morningItunesTrack = {
  ...itunesTrack,
  title: "朝の歌",
  itunesUrl: "https://music.apple.com/jp/album/morning/3?i=4&app=itunes",
};
const youtubeCovered = {
  ...youtubeTrack,
  artworkUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
};

const findCovers = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLImageElement>(".music-artwork img"),
];
const findBadges = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLImageElement>('img[src^="/music/itunes-"]'),
];
const standardBadge = {
  src: "/music/itunes-badge.png",
  width: "110",
  height: "40",
  name: "夜の歌 / Example Download on iTunes（新しいタブで開く）",
};
const smallBadge = {
  src: "/music/itunes-small.svg",
  width: "79",
  height: "16",
  name: "夜の歌 / Example を iTunes Store で開く（新しいタブで開く）",
};

/** 再生中・最近・両方の順位に同じ曲を出す */
const everywhere = (song: typeof itunesTrack | typeof youtubeCovered) =>
  summary({
    nowPlaying: { ...song, playback, expiresInMs: 75_000 },
    recent: [{ ...song, listenedOn: "2026-12-28" }],
    topTracks: [{ ...song, count: 3 }],
    topWorks: [{ ...song, count: 5, recordingCount: 2 }],
  });

const songPlaces = [
  { place: "ホーム", View: HomeListening, ranking: null, rows: 1, badges: [standardBadge] },
  {
    place: "音楽ページの音源別",
    View: MusicView,
    ranking: "音源別",
    rows: 3,
    badges: [standardBadge, smallBadge, smallBadge],
  },
  {
    place: "音楽ページの楽曲別",
    View: MusicView,
    ranking: "楽曲別",
    rows: 3,
    badges: [standardBadge, smallBadge, smallBadge],
  },
];

it.each(songPlaces)("$placeでは、iTunes の画像を使う曲の曲名とバッジを購入ページにつなぐ", async ({
  View,
  ranking,
  rows,
  badges,
}) => {
  respond = () => everywhere({ ...itunesTrack, video: youtubeTrack.video });
  const { container } = await renderFresh(<View />);
  if (ranking) fireEvent.click(screen.getByRole("button", { name: ranking }));

  const titles = screen.getAllByRole("link", { name: /^夜の歌 \/ Example を iTunes で購入/ });
  const badgeLinks = findBadges(container).map((badge) => badge.closest("a") as HTMLElement);
  expect(titles).toHaveLength(rows);
  for (const link of [...titles, ...badgeLinks]) {
    expect(link).toHaveAttribute("href", itunesTrack.itunesUrl);
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  }
  for (const title of titles) {
    expect(title).toHaveAttribute("title", title.getAttribute("aria-label"));
  }
  expect(
    badgeLinks.map((link) => {
      const image = link.querySelector("img");
      return {
        src: image?.getAttribute("src"),
        width: image?.getAttribute("width"),
        height: image?.getAttribute("height"),
        name: link.getAttribute("aria-label"),
      };
    }),
  ).toEqual(badges);
  expect(findCovers(container)).toHaveLength(rows);
  expect(container.querySelector("a a")).toBeNull();
});

it.each(songPlaces)("$placeでは、iTunes のバッジを読み込めない曲の画像を出さない", async ({
  View,
  ranking,
  rows,
}) => {
  respond = () => everywhere(itunesTrack);
  const { container } = await renderFresh(<View />);
  if (ranking) fireEvent.click(screen.getByRole("button", { name: ranking }));
  const badges = findBadges(container);
  expect(badges).toHaveLength(rows);
  for (const badge of badges) fireEvent.error(badge);

  expect(container.querySelector("img")).toBeNull();
  const titles = screen.getAllByRole("link", { name: /iTunes で購入/ });
  expect(titles).toHaveLength(rows);
  for (const title of titles) expect(title).toHaveAttribute("href", itunesTrack.itunesUrl);
});

it("iTunes のバッジを読み込めなかった曲は更新後も画像を出さず、次の曲ではバッジごと読み直す", async () => {
  respond = () => summary({ nowPlaying: { ...itunesTrack, expiresInMs: 180_000 } });
  const { container } = await renderFresh(<HomeListening />);
  fireEvent.error(findBadges(container)[0]);
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(container.querySelector("img")).toBeNull();

  respond = () => summary({ nowPlaying: { ...morningItunesTrack, expiresInMs: 180_000 } });
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(findBadges(container)).toHaveLength(1);
  expect(findCovers(container)).toHaveLength(1);
});

it("再生中の曲がなければ、順位の先頭も含めて一覧のすべての行に小型のバッジを付ける", async () => {
  respond = () =>
    summary({
      recent: [{ ...itunesTrack, listenedOn: "2026-12-28" }],
      topTracks: [
        { ...itunesTrack, count: 3 },
        { ...morningItunesTrack, count: 2 },
      ],
    });
  const { container } = await renderFresh(<MusicView />);

  expect(findCovers(container)).toHaveLength(3);
  expect(findBadges(container).map((badge) => badge.getAttribute("src"))).toEqual(
    Array(3).fill(smallBadge.src),
  );
});

it("一覧で小型のバッジを読み込めない行だけ画像を隠し、その行が次の曲に変われば両方を読み直す", async () => {
  const listenedOn = "2026-12-28";
  respond = () =>
    summary({
      recent: [
        { ...itunesTrack, listenedOn },
        { ...morningItunesTrack, listenedOn },
      ],
    });
  const { container } = await renderFresh(<MusicView />);
  const countImages = () =>
    screen.getAllByRole("listitem").map((row) => [findCovers(row).length, findBadges(row).length]);

  fireEvent.error(findBadges(container)[0]);
  expect(countImages()).toEqual([
    [0, 0],
    [1, 1],
  ]);

  respond = () =>
    summary({
      recent: [
        { ...morningItunesTrack, listenedOn },
        { ...itunesTrack, listenedOn },
      ],
    });
  await act(() => vi.advanceTimersByTimeAsync(15_000));
  expect(countImages()).toEqual([
    [1, 1],
    [1, 1],
  ]);
});

it.each(songPlaces)("$placeでは、YouTube のサムネイルに元動画への表示を添える", async ({
  View,
  ranking,
  rows,
}) => {
  respond = () => everywhere(youtubeCovered);
  const { container } = await renderFresh(<View />);
  if (ranking) fireEvent.click(screen.getByRole("button", { name: ranking }));

  const credits = screen.getAllByRole("link", { name: /の元動画を YouTube で開く/ });
  expect(credits).toHaveLength(rows);
  for (const credit of credits) {
    expect(credit).toHaveAttribute("href", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(credit.querySelector("img")).toHaveAttribute("src", "/music/youtube-icon.svg");
  }
  expect(findCovers(container)).toHaveLength(rows);
  expect(findBadges(container)).toHaveLength(0);
  expect(container.querySelector("a a")).toBeNull();
});

it("端末のジャケットを使う曲には、iTunes や YouTube の画像としての表示を付けない", async () => {
  const phoneCovered = { artworkUrl: phoneArtworkUrl, expiresInMs: 180_000 };
  respond = () => summary({ nowPlaying: { ...itunesTrack, ...phoneCovered } });
  const { container } = await renderFresh(<HomeListening />);
  expect(findCovers(container)[0]).toHaveAttribute("src", phoneArtworkUrl);
  expect(findBadges(container)).toHaveLength(0);
  expect(getSongLink(/iTunes で購入/)).toHaveAttribute("href", itunesTrack.itunesUrl);

  respond = () => summary({ nowPlaying: { ...youtubeCovered, ...phoneCovered } });
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(findCovers(container)[0]).toHaveAttribute("src", phoneArtworkUrl);
  expect(screen.queryByRole("link", { name: /の元動画を/ })).not.toBeInTheDocument();
});

type Listen = ListeningNow["recent"][number];

const nightListen: Listen = { ...track, listenedOn: "2026-12-28" };
const morningListen: Listen = { title: "朝の歌", artist: "Example", listenedOn: "2026-12-28" };

/** 公開 API と同じく view ごとに別の本文を返す。順位の回数は記録の件数にする */
function serveMusic(initial: Partial<ListeningNow> = {}) {
  const state = { nowPlaying: null, recent: [nightListen], ...initial } as ListeningNow;
  respond = (url) => {
    const { searchParams } = new URL(url, "https://example.com");
    const { nowPlaying, recent } = state;
    switch (searchParams.get("view")) {
      case "home":
        return Response.json({ nowPlaying, recent: recent.slice(0, 1) });
      case "now":
        return Response.json({ nowPlaying, recent });
      case "ranking":
        return Response.json({
          period: searchParams.get("period"),
          topTracks: [{ title: "集計した曲", artist: "Example", count: recent.length }],
          topWorks: [],
          topArtists: [],
        });
      default:
        return new Response(null, { status: 400 });
    }
  };
  return state;
}

/** 前回呼んでからの取得先 */
function takeRequests() {
  const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
  vi.mocked(fetch).mockClear();
  return urls;
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const homeUrl = "/api/music?view=home";
const nowUrl = "/api/music?view=now";
const rankingUrl = (period: string) => `/api/music?view=ranking&period=${period}`;
const playing = { ...track, playback, expiresInMs: 75_000 };

it("ホームは専用の応答だけを、再生中は 5 秒、それ以外は 15 秒ごとに取得する", async () => {
  const server = serveMusic({ nowPlaying: playing });
  await renderFresh(<HomeListening />);
  expect(takeRequests()).toEqual([homeUrl]);
  await pass(10_000);
  expect(takeRequests()).toEqual([homeUrl, homeUrl]);

  server.nowPlaying = null;
  server.recent = [morningListen, nightListen];
  await pass(5_000);
  expect(takeRequests()).toEqual([homeUrl]);
  expect(screen.getByText("朝の歌 / Example")).toBeInTheDocument();

  await pass(14_000);
  expect(takeRequests()).toEqual([]);
  server.nowPlaying = playing;
  await pass(1_000);
  expect(takeRequests()).toEqual([homeUrl]);
  await pass(5_000);
  expect(takeRequests()).toEqual([homeUrl]);
});

it("音楽ページは、記録が変わらない間は順位を 5 分ごとにだけ取得する", async () => {
  const server = serveMusic({ nowPlaying: playing });
  await renderFresh(<MusicView />);
  expect(takeRequests()).toEqual([nowUrl, rankingUrl("7d")]);

  await pass(60_000);
  expect(takeRequests()).toEqual(Array(12).fill(nowUrl));

  server.recent = [{ ...nightListen, artworkUrl: "/covers/night.jpg" }];
  server.nowPlaying = { ...playing, title: "朝の歌" };
  await pass(235_000);
  expect(takeRequests()).not.toContain(rankingUrl("7d"));
  await pass(5_000);
  expect(takeRequests()).toContain(rankingUrl("7d"));
});

it("最近の記録が変わったら、表示中の期間の順位を一度だけ取り直す", async () => {
  const server = serveMusic({ nowPlaying: playing });
  await renderFresh(<MusicView />);
  await pass(5_000);
  takeRequests();

  fireEvent.click(screen.getByRole("button", { name: "30日" }));
  await pass(0);
  expect(takeRequests()).toEqual([rankingUrl("30d")]);
  fireEvent.click(screen.getByRole("button", { name: "楽曲別" }));
  fireEvent.click(screen.getByRole("button", { name: "音源別" }));
  await pass(0);
  expect(takeRequests()).toEqual([]);

  server.recent = [morningListen, nightListen];
  await pass(5_000);
  expect(takeRequests()).toEqual([nowUrl, rankingUrl("30d")]);
  expect(screen.getByText("2回")).toBeInTheDocument();
  await pass(5_000);
  expect(takeRequests()).toEqual([nowUrl]);
});

it("記録が変わる前に始めた順位の応答が後から届いても、新しい順位を上書きしない", async () => {
  const server = serveMusic({ nowPlaying: playing });
  await renderFresh(<MusicView />);
  await pass(4_900);

  const serve = respond;
  let deliverOldRanking = () => {};
  vi.mocked(fetch).mockImplementation(async (input) => {
    const response = serve(String(input));
    if (String(input) === rankingUrl("30d") && server.recent.length === 1) {
      await new Promise<void>((resolve) => {
        deliverOldRanking = resolve;
      });
    }
    return response;
  });
  fireEvent.click(screen.getByRole("button", { name: "30日" }));
  await pass(0);
  expect(screen.getByText("読み込み中")).toBeInTheDocument();

  server.recent = [morningListen, nightListen];
  await pass(100);
  expect(screen.getByText("2回")).toBeInTheDocument();
  deliverOldRanking();
  await pass(0);
  expect(screen.getByText("2回")).toBeInTheDocument();
  expect(screen.queryByText("1回")).not.toBeInTheDocument();
});

it("記録が変わった直後に、取得したばかりの別の期間へ戻しても、古い順位を使い回さない", async () => {
  const server = serveMusic({ nowPlaying: playing });
  await renderFresh(<MusicView />);
  await pass(4_000);
  fireEvent.click(screen.getByRole("button", { name: "30日" }));
  await pass(500);
  fireEvent.click(screen.getByRole("button", { name: "7日" }));
  server.recent = [morningListen, nightListen];
  await pass(500);
  takeRequests();

  fireEvent.click(screen.getByRole("button", { name: "30日" }));
  await pass(100);
  expect(takeRequests()).toEqual([rankingUrl("30d")]);
  expect(screen.getByText("2回")).toBeInTheDocument();
});

it("最初の取得に失敗した後で記録が届いたら、先に取れていた順位を取り直す", async () => {
  const server = serveMusic();
  const serve = respond;
  respond = (url) => (url === nowUrl ? new Response(null, { status: 503 }) : serve(url));
  await renderFresh(<MusicView />);
  expect(screen.getByText("1回")).toBeInTheDocument();

  server.recent = [morningListen, nightListen];
  respond = serve;
  await pass(10_000);
  expect(screen.getByText("朝の歌")).toBeInTheDocument();
  expect(screen.getByText("2回")).toBeInTheDocument();
});

it("公開停止はどちらの応答で分かっても優先し、再公開したら順位も 5 分待たずに戻る", async () => {
  const server = serveMusic({ nowPlaying: playing });
  const serve = respond;
  const { container } = await renderFresh(<MusicView />);

  respond = (url) => (url === nowUrl ? new Response(null, { status: 404 }) : serve(url));
  await pass(5_000);
  expect(container).toHaveTextContent("");
  respond = () => new Response(null, { status: 503 });
  await pass(15_000);
  expect(container).toHaveTextContent("");
  respond = serve;
  await pass(60_000);
  expect(screen.getByText("1回")).toBeInTheDocument();

  respond = (url) => (url === nowUrl ? serve(url) : new Response(null, { status: 404 }));
  server.recent = [morningListen, nightListen];
  await pass(5_000);
  expect(container).toHaveTextContent("");
  respond = serve;
  await pass(5_000);
  expect(screen.getByText("2回")).toBeInTheDocument();
});

it("隠れている間と圏外の間は取得せず、戻ったらすぐ取得して再生中の間隔に戻る", async () => {
  const server = serveMusic();
  await renderFresh(
    <>
      <HomeListening />
      <MusicView />
    </>,
  );
  await pass(6_000);
  takeRequests();

  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  await pass(10 * 60_000);
  expect(takeRequests()).toEqual([]);

  server.nowPlaying = playing;
  visibility.mockRestore();
  document.dispatchEvent(new Event("visibilitychange"));
  await pass(0);
  expect(takeRequests().sort()).toEqual([homeUrl, nowUrl, rankingUrl("7d")]);
  await pass(5_000);
  expect(takeRequests().sort()).toEqual([homeUrl, nowUrl]);

  window.dispatchEvent(new Event("offline"));
  await pass(10 * 60_000);
  expect(takeRequests()).toEqual([]);
  window.dispatchEvent(new Event("online"));
  await pass(0);
  expect(takeRequests().sort()).toEqual([homeUrl, nowUrl, rankingUrl("7d")]);
});

function leaveTab() {
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  return () => {
    visibility.mockRestore();
    document.dispatchEvent(new Event("visibilitychange"));
  };
}

function goOffline() {
  const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  window.dispatchEvent(new Event("offline"));
  return () => {
    onLine.mockRestore();
    window.dispatchEvent(new Event("online"));
  };
}

const absences: [string, () => () => void][] = [
  ["タブを隠している間", leaveTab],
  ["圏外の間", goOffline],
];

it.each(absences)("%sに記録が増えても、戻ったときの順位の取得は一度で済む", async (_, leave) => {
  const server = serveMusic({ nowPlaying: playing });
  await renderFresh(<MusicView />);
  await pass(6_000);
  const comeBack = leave();
  await pass(60_000);
  takeRequests();

  server.recent = [morningListen, nightListen];
  comeBack();
  await pass(0);
  expect(takeRequests()).toEqual([nowUrl, rankingUrl("7d")]);
  expect(screen.getByText("2回")).toBeInTheDocument();
  await pass(5_000);
  expect(takeRequests()).toEqual([nowUrl]);
});

it.each(absences)("%sは失敗した順位を再試行せず、戻ったら取り直す", async (_, leave) => {
  serveMusic();
  const serve = respond;
  respond = (url) => (url === nowUrl ? serve(url) : new Response(null, { status: 503 }));
  await renderFresh(<MusicView />);
  const comeBack = leave();
  // 離れる前に予約された再試行だけは走る
  await pass(60_000);
  takeRequests();
  await pass(10 * 60_000);
  expect(takeRequests()).toEqual([]);

  respond = serve;
  comeBack();
  await pass(0);
  expect(takeRequests()).toEqual([nowUrl, rankingUrl("7d")]);
  expect(screen.getByText("1回")).toBeInTheDocument();
});

it("戻ったときに再生中の取得が失敗しても、順位の応答で公開停止が分かる", async () => {
  serveMusic();
  const { container } = await renderFresh(<MusicView />);
  await pass(6_000);
  const comeBack = leaveTab();

  respond = (url) => new Response(null, { status: url === nowUrl ? 503 : 404 });
  comeBack();
  await pass(0);
  expect(container).toHaveTextContent("");
});

it("履歴の日付見出しを日ごとに1つ表示し、同じ曲のリピートも日付順に残す", async () => {
  const first = { ...track, listenedOn: "2026-12-29" };
  respond = () => summary({ recent: [first, first, { ...nextCovered, listenedOn: "2026-12-28" }] });
  await renderFresh(<MusicView />);
  expect(screen.getAllByRole("heading", { name: "2026 / 12 / 29" })).toHaveLength(1);
  expect(screen.getByRole("heading", { name: "2026 / 12 / 28" })).toBeInTheDocument();
  expect(screen.getAllByRole("listitem").map((row) => row.querySelector("time")?.dateTime)).toEqual(
    ["2026-12-29", "2026-12-29", "2026-12-28"],
  );
});
