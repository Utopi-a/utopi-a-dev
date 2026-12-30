import { describe, expect, it } from "vitest";
import { diffContent } from "./content-diff";

const base = { title: "題名", excerpt: "概要", body: "一\n\n二\n\n三", tags: ["a", "b"] };

describe("diffContent", () => {
  it("段落の置き換えと、題名・概要・タグの違いを分けて返す", () => {
    const diff = diffContent({
      before: base,
      after: {
        title: "新しい題名",
        excerpt: "概要",
        body: "一\n\n弐\n\n三\n\n四",
        tags: ["b", "c"],
      },
    });
    expect(diff.title).toEqual({ before: "題名", after: "新しい題名" });
    expect(diff.excerpt).toBeNull();
    expect(diff.tags).toEqual({ removed: ["a"], added: ["c"] });
    expect(diff.body).toEqual([
      { type: "unchanged", count: 1 },
      { type: "changed", removed: ["二"], added: ["弐"] },
      { type: "unchanged", count: 1 },
      { type: "changed", removed: [], added: ["四"] },
    ]);
  });

  it("画面に出ないリンク定義の変更も差分に出す", () => {
    const diff = diffContent({
      before: { ...base, body: "[店][s]\n\n[s]: https://example.com/a" },
      after: { ...base, body: "[店][s]\n\n[s]: https://example.com/b" },
    });
    expect(diff.body.at(-1)).toEqual({
      type: "changed",
      removed: ["[s]: https://example.com/a"],
      added: ["[s]: https://example.com/b"],
    });
  });

  it("空行だけの違いを「同じ」と扱わない", () => {
    const diff = diffContent({ before: base, after: { ...base, body: "一\n\n\n二\n\n三" } });
    expect(diff.isSame).toBe(false);
    expect(diff.hasOnlyBlankLineChanges).toBe(true);
  });
});
