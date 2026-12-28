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

let respond: (url: string) => Response;

function summary(overrides: Partial<ListeningNow & ListeningRanking> = {}): Response {
  return Response.json({
    nowPlaying: null,
    recent: [],
    topTracks: [],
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
  expect(screen.getByText("再生中")).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(screen.queryByText("再生中")).not.toBeInTheDocument();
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
  expect(screen.getByText("いまは表示できません")).toBeInTheDocument();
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
  expect(screen.getByRole("link", { name: /夜の歌 \/ Example/ })).toHaveAttribute("href", "/music");

  respond = () => summary({ nowPlaying: { ...nextCovered, expiresInMs: 180_000 } });
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(container.querySelector("img")).toHaveAttribute("src", "/covers/morning.jpg");
});

it("再生中がなければ、最近聴いた曲のジャケットをホームに出す", async () => {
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
      topArtists: [{ artist: "Example", count: 4 }],
    });
  const { container } = await renderFresh(<MusicView />);

  const covers = [...container.querySelectorAll("img")].map((image) => image.getAttribute("src"));
  expect(covers).toEqual(["/covers/night.jpg", "/covers/night.jpg", "/covers/morning.jpg"]);
  const artistRow = screen.getByText("4回").closest("li");
  expect(artistRow?.querySelector("img, svg")).toBeNull();
});

it("公開停止を検知したら開いているホームと音楽ページから曲と順位を消す", async () => {
  respond = () =>
    summary({
      nowPlaying: { ...covered, expiresInMs: 180_000 },
      recent: [{ ...nextCovered, listenedOn: "2026-12-28" }],
      topTracks: [{ ...covered, count: 3 }],
      topArtists: [{ artist: "Example", count: 4 }],
    });
  const { container } = await renderFresh(
    <>
      <HomeListening />
      <MusicView />
    </>,
  );
  expect(screen.getByRole("link")).toHaveAttribute("href", "/music");
  expect(screen.getByText("3回")).toBeInTheDocument();
  expect(screen.getByText("朝の歌")).toBeInTheDocument();

  respond = () => new Response(null, { status: 404 });
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(container).not.toHaveTextContent(/夜の歌|朝の歌|Example|3回|4回/);
  expect(container.querySelector("img")).toBeNull();
});
