import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TrackArtwork } from "@/features/music/track-artwork/track-artwork";

const track = { title: "夜の歌", artist: "Example" };
const covered = { ...track, artworkUrl: "/covers/night.jpg" };

it("ジャケットを装飾として、Cookie と参照元を送らずに読み込む", () => {
  const { container } = render(<TrackArtwork track={covered} />);
  const image = container.querySelector("img");

  expect(image).toHaveAttribute("src", "/covers/night.jpg");
  expect(image).toHaveAttribute("alt", "");
  expect(image).toHaveAttribute("crossorigin", "anonymous");
  expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
});

it.each([undefined, null])("ジャケットが %s なら、画像を読み込まずレコードを出す", (artworkUrl) => {
  const { container } = render(<TrackArtwork track={{ ...track, artworkUrl }} />);
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("svg")).toBeInTheDocument();
});

it("同じ曲のレコードはいつも同じ見た目で、別の曲とは変わる", () => {
  const first = render(<TrackArtwork track={track} />).container.innerHTML;
  const again = render(<TrackArtwork track={{ ...track }} />).container.innerHTML;
  const other = render(<TrackArtwork track={{ ...track, title: "朝の歌" }} />).container.innerHTML;

  expect(again).toBe(first);
  expect(other).not.toBe(first);
});

it("読み込みに失敗した画像は消え、同じ曲の更新では戻らず、次の曲では読み直す", () => {
  const { container, rerender } = render(<TrackArtwork track={covered} />);
  fireEvent.error(container.querySelector("img") as HTMLImageElement);
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("svg")).toBeInTheDocument();

  rerender(<TrackArtwork track={{ ...covered }} />);
  expect(container.querySelector("img")).toBeNull();

  // 同じアルバムの次の曲は、画像の URL も同じになる
  rerender(<TrackArtwork track={{ ...covered, title: "朝の歌" }} />);
  expect(container.querySelector("img")).toHaveAttribute("src", "/covers/night.jpg");
});

it("CORS を許可しない配信元の画像は同一オリジン経由で読み込み、失敗したらレコードに戻す", () => {
  const artworkUrl = "https://nicovideo.cdn.nimg.jp/thumbnails/100/100.200";
  const { container } = render(<TrackArtwork track={{ ...track, artworkUrl }} />);
  const image = container.querySelector("img") as HTMLImageElement;
  const source = new URL(image.src);

  expect(source.origin).toBe(window.location.origin);
  expect(source.pathname).toBe("/_next/image");
  expect(source.searchParams.get("url")).toBe(artworkUrl);
  expect(image).toHaveClass("music-artwork-cover");
  expect(image).toHaveAttribute("alt", "");

  fireEvent.error(image);
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("svg")).toBeInTheDocument();
});

describe("端末から届いたジャケットの読み直し", () => {
  const phoneCovered = {
    ...track,
    artworkUrl: "/api/music/artwork/11111111-1111-4111-8111-111111111111",
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function failImage(container: HTMLElement) {
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    expect(container.querySelector("img")).toBeNull();
  }

  function advance(milliseconds: number) {
    act(() => {
      vi.advanceTimersByTime(milliseconds);
    });
  }

  it("再生中の曲は失敗の 2 秒後と、次の失敗の 10 秒後にだけ読み直す", () => {
    const { container } = render(<TrackArtwork track={phoneCovered} isCurrent />);

    failImage(container);
    advance(1_999);
    expect(container.querySelector("img")).toBeNull();
    advance(1);
    expect(container.querySelector("img")).toHaveAttribute("src", phoneCovered.artworkUrl);

    failImage(container);
    advance(9_999);
    expect(container.querySelector("img")).toBeNull();
    advance(1);
    expect(container.querySelector("img")).toHaveAttribute("src", phoneCovered.artworkUrl);

    failImage(container);
    advance(60_000);
    expect(container.querySelector("img")).toBeNull();
  });

  it("読み込めた画像は、時間が経っても読み込み直さない", () => {
    const { container } = render(<TrackArtwork track={phoneCovered} isCurrent />);
    failImage(container);
    advance(2_000);
    const image = container.querySelector("img") as HTMLImageElement;
    fireEvent.load(image);

    advance(60_000);
    expect(container.querySelector("img")).toBe(image);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    { name: "配信元の画像", artworkUrl: "https://example.com/night.jpg", isCurrent: true },
    { name: "再生中でない曲", artworkUrl: phoneCovered.artworkUrl, isCurrent: false },
  ])("$nameは読み直さない", ({ artworkUrl, isCurrent }) => {
    const { container } = render(
      <TrackArtwork track={{ ...track, artworkUrl }} isCurrent={isCurrent} />,
    );
    failImage(container);
    advance(60_000);
    expect(container.querySelector("img")).toBeNull();
  });

  it("曲が変わるか表示をやめたら、待っている読み直しを取り消す", () => {
    const { container, rerender, unmount } = render(
      <TrackArtwork track={phoneCovered} isCurrent />,
    );
    failImage(container);
    rerender(<TrackArtwork track={{ ...phoneCovered, title: "朝の歌" }} isCurrent />);
    expect(vi.getTimerCount()).toBe(0);

    failImage(container);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("iTunes の拡大画像だけが失敗したら、元画像を使ってから代替表示に戻る", () => {
  const artworkUrl = "https://is1-ssl.mzstatic.com/image/thumb/test/100x100bb.jpg";
  const large = artworkUrl.replace("100x100", "300x300");
  const { container } = render(<TrackArtwork track={{ ...track, artworkUrl }} />);
  const image = container.querySelector("img") as HTMLImageElement;
  expect(image).toHaveAttribute("srcset", `${artworkUrl} 100w, ${large} 300w`);
  expect(image).toHaveAttribute("sizes", "auto, 10rem");
  Object.defineProperty(image, "currentSrc", { value: large });
  fireEvent.error(image);
  const original = container.querySelector("img") as HTMLImageElement;
  expect(original).toHaveAttribute("src", artworkUrl);
  expect(original).not.toHaveAttribute("srcset");
  fireEvent.error(original);
  expect(container.querySelector("img")).toBeNull();
});

it("配信元の違う画像には iTunes のサイズ指定を足さない", () => {
  const artworkUrl = "https://example.org/image/thumb/test/100x100bb.jpg";
  const { container } = render(<TrackArtwork track={{ ...track, artworkUrl }} />);
  expect(container.querySelector("img")).not.toHaveAttribute("srcset");
});
