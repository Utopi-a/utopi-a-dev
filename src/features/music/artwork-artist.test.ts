import { describe, expect, it } from "vitest";
import { artworkArtistName } from "@/features/music/artwork-artist";

describe("artworkArtistName", () => {
  it.each([
    ["  Example Band  ", "Example Band"],
    ["Example Band - Topic", "Example Band"],
    ["Example Band - Topic - Topic", "Example Band - Topic"],
    ["ワルキューレ (JUNNA, 鈴木みのり, 安野希世乃, 東山奈央, 西田望見)", "ワルキューレ"],
    ["ワルキューレ（JUNNA、鈴木みのり、安野希世乃）", "ワルキューレ"],
    ["ワルキューレ（JUNNA，鈴木みのり，安野希世乃）", "ワルキューレ"],
    ["Example Band (Alice, Olivia, Bob) - Topic", "Example Band"],
  ])("%s は %s にする", (artist, expected) => {
    expect(artworkArtistName(artist)).toBe(expected);
  });

  it.each([
    "Example Band",
    "Topic",
    "Hot Topic",
    "Example-Topic",
    "Example Band (UK)",
    "Example Band (Alice, Bob)",
    "Example Band (Alice, Bob, Alice)",
    "Example Band (Alice, Bob, )",
    "Example Band (1, 2, 3)",
    "Example Band (ジョン・スミス・ジュニア)",
    "Example Band (feat. Alice, Bob, Carol)",
    "Example Band feat. Alice, Bob, Carol",
    "Example Band (Alice, Bob, Carol cover)",
    "Example Band (Live, Remastered, Tokyo)",
    "Example Band（ライブ、東京、大阪）",
    "Example Band (aka Alice, Bob, Carol)",
    "アリス（別名ボブ、キャロル、デイブ）",
    "アリス (CV: ボブ, キャロル, デイブ)",
    "Example Band (Alice, Bob, Carol) Trio",
    "Example Band (Alice, Bob, Carol",
    "(Alice, Bob, Carol)",
    "Alice, Bob, Carol",
  ])("%s は変えない", (artist) => {
    expect(artworkArtistName(artist)).toBe(artist);
  });
});
