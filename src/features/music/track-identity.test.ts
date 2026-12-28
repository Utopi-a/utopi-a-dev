import { describe, expect, it } from "vitest";
import { buildListenKeys, cleanTrackTitle } from "@/features/music/track-identity";

describe("cleanTrackTitle", () => {
  it.each([
    ["[MV] Night", "Night"],
    ["【MV】夜の歌", "夜の歌"],
    ["［ＭＶ］ 夜の歌", "夜の歌"],
    ["[Official Music Video] Night", "Night"],
    ["【official  music video】[M/V] Night", "Night"],
    ["Night / Example Band", "Night"],
    ["夜の歌　／　ＥＸＡＭＰＬＥ band", "夜の歌"],
    ["Night - Example Band", "Night"],
    ["【MV】Night (Live) feat. Guest / Example Band", "Night (Live) feat. Guest"],
    ["Day / Night / Example Band", "Day / Night"],
  ])("%s は %s にする", (title, expected) => {
    expect(cleanTrackTitle({ title, artist: "Example Band" })).toBe(expected);
  });

  it.each([
    "Night (Live)",
    "Night - Remix",
    "Night (cover)",
    "Night feat. Guest",
    "[Live] Night",
    "[MV Edit] Night",
    "【MV】",
    "[MV] \u200b",
    "MV Night",
    "Night [MV]",
    "[MV】Night",
    "Night / Example",
    "Night / Example Band (Live)",
    "Night/Example Band",
    "Night Example Band",
    "/ Example Band",
    "Example Band - Night",
    "Example Band",
  ])("%s は変えない", (title) => {
    expect(cleanTrackTitle({ title, artist: "Example Band" })).toBe(title);
  });

  it("区切りの記号を含むアーティスト名も、全体が一致すれば外す", () => {
    expect(cleanTrackTitle({ title: "Night / A / B", artist: "A / B" })).toBe("Night");
    expect(cleanTrackTitle({ title: "Night / A / B", artist: "A" })).toBe("Night / A / B");
  });
});

describe("buildListenKeys", () => {
  const trackKey = (title: string, artist = "Example") =>
    buildListenKeys({ title, artist }).trackKey;

  it("動画の表示とアーティスト名の有無だけが違う曲を、同じ曲とみなす", () => {
    expect(trackKey("【MV】ＮＩＧＨＴ / example")).toBe(trackKey("Night"));
  });

  it.each([
    ["Night (Live)", "Example"],
    ["Night Remix", "Example"],
    ["Night / Other", "Example"],
    ["Night", "Other"],
  ])("%s（%s）は Night（Example）と別の曲とみなす", (title, artist) => {
    expect(trackKey(title, artist)).not.toBe(trackKey("Night"));
  });
});
