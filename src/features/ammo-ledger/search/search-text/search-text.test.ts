import { describe, expect, it } from "vitest";
import { buildSearchMatcher, buildSearchText } from "./search-text";

const searchText = buildSearchText({
  fields: ["ニッコー栃木 射撃場", "栃木県", "栃木県佐野市1-2", null, "ＡＢＣ銃砲"],
});

function matches(query: string) {
  return buildSearchMatcher({ query })?.(searchText);
}

describe("buildSearchMatcher", () => {
  it.each([
    ["ひらがな", "にっこー"],
    ["半角カタカナ", "ﾆｯｺｰ"],
    ["空白を省いた語", "ニッコー栃木射撃場"],
    ["半角の英字", "abc"],
    ["全角の数字", "１-２"],
    ["全角の空白で区切った複数の語", "佐野　射撃"],
  ])("%s でも一致する", (_, query) => {
    expect(matches(query)).toBe(true);
  });

  it("どれか1語でも含まなければ一致しない", () => {
    expect(matches("栃木 群馬")).toBe(false);
  });

  it("別々の項目をつないだ文字には一致しない", () => {
    expect(matches("射撃場栃木県")).toBe(false);
  });

  it("空白だけの検索語は、検索していないものとして扱う", () => {
    expect(buildSearchMatcher({ query: " 　 " })).toBeNull();
  });
});
