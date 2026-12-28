import { fireEvent, render } from "@testing-library/react";
import { expect, it } from "vitest";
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
