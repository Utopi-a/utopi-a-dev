import type { Paragraph } from "mdast";
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "@/features/blog/markdown/parse-markdown";
import { buildCardMarkdown, toCardInput } from "./build-card-markdown";

function build({ url, title = "", isAd = false }: { url: string; title?: string; isAd?: boolean }) {
  const result = buildCardMarkdown({ url, title, isAd });
  if (!result.ok) throw new Error(result.error);
  return result.markdown;
}

function parseOnlyParagraph(body: string) {
  const { children } = parseMarkdown({ body });
  expect(children).toHaveLength(1);
  expect(children[0]?.type).toBe("paragraph");
  return (children[0] as Paragraph).children;
}

describe("URL だけ", () => {
  it.each([
    "https://www.youtube.com/watch?v=abc_DEF-1&t=10s#t=5",
    "https://ja.wikipedia.org/wiki/Foo_(bar)",
    "https://example.com/a_b_c/*x*/~~y~~?q=$1&r=$2",
    "https://example.com/日本語?色=赤#見出し",
  ])("%s を変えずに入れる", (url) => {
    expect(build({ url: `  ${url}\n` })).toBe(url);
  });

  it.each([
    "https://example.com/wiki/Foo.",
    "https://example.com/a)",
    "https://example.com/?q=何?",
  ])("自動リンクから末尾が外れる %s は山括弧で囲む", (url) => {
    const markdown = build({ url });
    expect(markdown).toBe(`<${url}>`);
    expect(parseOnlyParagraph(markdown)).toMatchObject([{ type: "link", url }]);
  });
});

describe("題名付き", () => {
  const url = "https://example.com/a_(b)?x=1&y=*2*#z";

  it("広告の指定で記法を分ける", () => {
    expect(build({ url, title: " 架空の\n充電器 " })).toBe(`::card[架空の 充電器](<${url}>)`);
    expect(build({ url, title: "架空の充電器", isAd: true })).toBe(`::ad[架空の充電器](<${url}>)`);
  });

  it("角括弧とバックスラッシュをエスケープする", () => {
    expect(build({ url, title: String.raw`[新]\品` })).toBe(
      String.raw`::card[\[新\]\\品](<${url}>)`,
    );
  });

  it.each([
    "](https://evil.example/) [x",
    "**太字** _斜体_ ~~取消~~ `code` $x$",
    "![画像](https://evil.example/a.png)",
    "<script>alert(1)</script> &amp; &copy;",
    "https://evil.example と www.evil.example と a@evil.example",
    "末尾の円記号\\",
    "[^1] C-3PO #1 (限定)",
  ])("題名 %s は文字のまま 1 つのリンクに収まる", (title) => {
    const markdown = build({ url, title });
    expect(markdown).toMatch(/^::card\[/);
    const [link, ...rest] = parseOnlyParagraph(markdown);
    expect(link).toMatchObject({ data: { hProperties: { dataCard: "card" } } });
    expect(link).toMatchObject({ type: "link", url, children: [{ type: "text", value: title }] });
    expect(rest).toEqual([]);
  });
});

it.each([
  "",
  "example.com",
  "/blog/a",
  "http://example.com",
  "javascript:alert(1)",
  "https:example.com",
  "https:///example.com",
  "https://",
  "https://user@example.com",
  "https://user:pass@example.com",
  "https://example.com/a b",
  "https://example.com/\n::product[x]",
  "https://example.com/\u0000",
  "https://example.com/\u202e",
  "https://example.com/>)",
  'https://example.com/"',
  "https://example.com/`",
  "https://example.com\\@evil.example",
  "https://example.com/?a=1&amp;b=2",
  `https://example.com/${"a".repeat(2000)}`,
])("URL として %j を受け付けない", (url) => {
  expect(buildCardMarkdown({ url, title: "題名", isAd: false })).toMatchObject({
    ok: false,
    field: "url",
  });
});

it("題名なしでも広告の指定を保存する", () => {
  const url = "https://example.com";
  const markdown = build({ url, title: " ", isAd: true });
  expect(markdown).toBe("::ad[](<https://example.com>)");
  expect(parseOnlyParagraph(markdown)).toMatchObject([
    { type: "link", url, data: { hProperties: { dataCard: "ad" } } },
  ]);
});

it.each([
  ["", "", ""],
  [" https://example.com/?a=1#b\n", "https://example.com/?a=1#b", ""],
  ["http://example.com", "http://example.com", ""],
  ["架空の充電器", "", "架空の充電器"],
  ["1 段落目\n\n2 段落目", "", ""],
])("選んだ文字 %j を初期値にする", (selection, url, title) => {
  expect(toCardInput({ selection })).toEqual({ url, title, isAd: false });
});
