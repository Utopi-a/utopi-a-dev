import { describe, expect, it } from "vitest";
import { hasCoverLabel } from "@/features/music/cover-label";

describe("hasCoverLabel", () => {
  it.each([
    "【歌ってみた】夜の歌",
    "夜の歌【歌ってみた】",
    "[Cover] Night",
    "Night (cover)",
    "Night （ＣＯＶＥＲ）",
    "夜の歌（カバー）",
    "Night (Covered by Example)",
    "Night - Cover",
    "Night / Example cover",
    "夜の歌　／　ＥＸＡＭＰＬＥ　Ｃｏｖｅｒ",
    "[Cover] Night (Live)",
  ])("%s はカバーと分かる", (title) => {
    expect(hasCoverLabel(title)).toBe(true);
  });

  it.each([
    "Night",
    "Cover",
    "[Cover]",
    "【歌ってみた】",
    "- cover",
    "Undercover",
    "Night (Undercover)",
    "Cover Me",
    "Night (Cover Me)",
    "Cover Girl",
    "Discover",
    "Take Cover",
    "Deep Cover",
    "Night cover",
    "Night/Example cover",
    "Night / Undercover",
    "Night / Cover Me",
    "Run for Cover",
    "Night (Under Cover)",
    "Night (Not a Cover)",
    "Night - Not a Cover",
    "夜の歌【歌ってみたではありません】",
    "Nightcover",
    "カバー",
    "歌ってみた",
    "Night (Live)",
  ])("%s はカバーと決めない", (title) => {
    expect(hasCoverLabel(title)).toBe(false);
  });
});
