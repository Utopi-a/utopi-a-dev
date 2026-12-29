import { expect, it } from "vitest";
import { findTrackVideo } from "@/features/music/find-track-video";

it.each([
  ["https://i.ytimg.com/vi/aB3_-xyz012/hqdefault.jpg", { provider: "youtube", id: "aB3_-xyz012" }],
  ["https://nicovideo.cdn.nimg.jp/thumbnails/100/100.200", { provider: "niconico", id: "sm100" }],
  [
    "https://nicovideo.cdn.nimg.jp/thumbnails/29822304/29822304",
    { provider: "niconico", id: "sm29822304" },
  ],
])("%s から動画を特定する", (artworkUrl, expected) => {
  expect(findTrackVideo({ artworkUrl })).toEqual(expected);
});

it.each([
  undefined,
  "http://i.ytimg.com/vi/aB3_-xyz012/hqdefault.jpg",
  "https://i.ytimg.com.example/vi/aB3_-xyz012/hqdefault.jpg",
  "https://img.youtube.com/vi/aB3_-xyz012/hqdefault.jpg",
  "https://i.ytimg.com/vi/aB3_-xyz01/hqdefault.jpg",
  "https://i.ytimg.com/vi/aB3_-xyz0123/hqdefault.jpg",
  "https://i.ytimg.com/vi/aB3_-xyz012/maxresdefault.jpg",
  "https://i.ytimg.com/vi/aB3_-xyz012/hqdefault.jpg?size=1",
  "https://nicovideo.cdn.nimg.jp/thumbnails/101/100.200",
  "https://nicovideo.cdn.nimg.jp/thumbnails/100/101.200",
  "https://nicovideo.cdn.nimg.jp/thumbnails/100/100.200?size=1",
  "https://nicovideo.cdn.nimg.jp/thumbnails/100/101",
  "https://nicovideo.cdn.nimg.jp/thumbnails/100/100?size=1",
  "https://images.example/thumbnails/100/100.200",
  "https://coverartarchive.org/release/11111111-1111-4111-8111-111111111111/front-250",
  "/api/music/artwork/11111111-1111-4111-8111-111111111111",
])("%s からは動画を推測しない", (artworkUrl) => {
  expect(findTrackVideo({ artworkUrl })).toBeUndefined();
});
