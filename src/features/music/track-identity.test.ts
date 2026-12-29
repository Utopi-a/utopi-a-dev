import { describe, expect, it } from "vitest";
import { buildListenKeys, cleanArtistName, cleanTrackTitle } from "@/features/music/track-identity";

describe("cleanArtistName", () => {
  it.each([
    ["MAISONdes - Topic", "MAISONdes"],
    ["MAISONdes  - Topic", "MAISONdes"],
    ["Example - Topic - Topic", "Example - Topic"],
    ["ＥＸＡＭＰＬＥ  Band - Topic", "ＥＸＡＭＰＬＥ  Band"],
  ])("%s は %s にする", (artist, expected) => {
    expect(cleanArtistName(artist)).toBe(expected);
  });

  it.each([
    "MAISONdes",
    "Topic",
    " - Topic",
    "Example-Topic",
    "Example -Topic",
    "Example – Topic",
    "Example - topic",
    "Example - Topics",
    "Example - Topic Band",
    "Example / Topic",
  ])("%s は変えない", (artist) => {
    expect(cleanArtistName(artist)).toBe(artist);
  });
});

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

  it.each([
    ["】MOTTAI／P丸様。", "P丸様。", "MOTTAI"],
    ["】MOTTAI / P丸様。", "P丸様。", "MOTTAI"],
    ["】【MV】MOTTAI／P丸様。", "P丸様。", "MOTTAI"],
    ["】MOTTAI【Live】／P丸様。", "P丸様。", "MOTTAI【Live】"],
    ["【Live】MOTTAI／P丸様。", "P丸様。", "【Live】MOTTAI"],
    ["MOTTAI／P丸様。", "P丸様。 - Topic", "MOTTAI"],
    ["Night - Example - Topic", "Example - Topic", "Night"],
    ["Night／A／B", "A／B", "Night"],
  ])("%s（%s）は %s にする", (title, artist, expected) => {
    expect(cleanTrackTitle({ title, artist })).toBe(expected);
  });

  it.each([
    ["】MOTTAI", "P丸様。"],
    ["】MOTTAI／別の人", "P丸様。"],
    ["】MOTTAI／P丸様。（Live）", "P丸様。"],
    ["MOTTAI／別の人", "P丸様。 - Topic"],
    ["MOTTAI/P丸様。", "P丸様。"],
    ["MOTTAI｜P丸様。", "P丸様。"],
    ["MOTTAI - Topic", "P丸様。 - Topic"],
    ["／P丸様。", "P丸様。"],
    ["】／P丸様。", "P丸様。"],
  ])("%s（%s）は変えない", (title, artist) => {
    expect(cleanTrackTitle({ title, artist })).toBe(title);
  });
});

describe("buildListenKeys", () => {
  const trackKey = (title: string, artist = "Example") =>
    buildListenKeys({ title, artist }).trackKey;

  it("動画の表示とアーティスト名の有無だけが違う曲を、同じ曲とみなす", () => {
    expect(trackKey("【MV】ＮＩＧＨＴ / example")).toBe(trackKey("Night"));
  });

  it("自動生成チャンネルの名義と崩れた題名を、本来の名義と曲名と同じ曲とみなす", () => {
    const expected = buildListenKeys({ title: "MOTTAI", artist: "P丸様。" });
    expect(buildListenKeys({ title: "MOTTAI", artist: "P丸様。 - Topic" })).toEqual(expected);
    expect(buildListenKeys({ title: "】MOTTAI／P丸様。", artist: "P丸様。" })).toEqual(expected);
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
