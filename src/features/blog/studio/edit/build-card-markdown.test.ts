import type { Paragraph } from "mdast";
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "@/features/blog/markdown/parse-markdown";
import { buildCardMarkdown, splitPastedCard, toCardInput } from "./build-card-markdown";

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

describe("題名と URL の共有文", () => {
  const url = "https://amzn.asia/d/0abcDEF?ref_=cm_sw_r&tag=example-22#詳細";
  const title = "架空の 充電器 [65W]";

  it.each([
    ["題名の後に URL", `${title} ${url}`],
    ["題名の次の行に URL", `${title}\n${url}\n`],
    ["空行と CRLF", `${title}\r\n\r\n${url}`],
    ["URL の後に題名", `${url} ${title}`],
    ["URL の次の行に題名", `${url}\n${title}`],
    ["全角空白と複数行の題名", `架空の\n充電器\u3000[65W]\u3000${url}`],
    ["同じ URL の繰り返し", `${url}\n${title}\n${url}`],
  ])("%s を、貼っても選んでも同じ欄に分ける", (_, text) => {
    expect(splitPastedCard({ text, title: "", filledTitle: "" })).toEqual({ url, title });
    expect(toCardInput({ selection: text })).toEqual({ url, title, isAd: false });
  });

  it.each([
    "<b>太字</b> <img src=x onerror=alert(1)> &amp;",
    "](javascript:alert(1)) ::ad[x]",
    "Amazon.co.jp: 充電器 #PR @example www.example.com",
  ])("題名 %s は文字のまま、URL のリンク 1 つに収まる", (tricky) => {
    const input = toCardInput({ selection: `${tricky}\n${url}` });
    expect(input).toEqual({ url, title: tricky, isAd: false });
    expect(parseOnlyParagraph(build(input))).toMatchObject([
      { type: "link", url, children: [{ type: "text", value: tricky }] },
    ]);
  });

  it.each([
    "題名 https://a.example https://b.example",
    "https://a.example\nhttps://b.example",
    "https://a.example/?x=1 題名 https://a.example/?x=2",
    "[題名](https://b.example) https://a.example",
    '<a href="https://b.example">題名</a> https://a.example',
    "題名https://a.example",
  ])("リンク先を 1 つに決められない %s は分けない", (text) => {
    expect(splitPastedCard({ text, title: "", filledTitle: "" })).toBeNull();
    expect(toCardInput({ selection: text })).toEqual({ url: "", title: "", isAd: false });
  });

  it("長すぎる題名は黙って切らず、入れるときに知らせる", () => {
    const long = "あ".repeat(201);
    const input = toCardInput({ selection: `${long} ${url}` });
    expect(input.title).toBe(long);
    expect(buildCardMarkdown(input)).toMatchObject({ ok: false, field: "title" });
  });

  it("自分で書いた題名を残し、自動で入れた題名だけを替える", () => {
    const text = `${title} ${url}`;
    expect(splitPastedCard({ text, title: "自分の題名", filledTitle: "" })).toEqual({
      url,
      title: "自分の題名",
    });
    expect(splitPastedCard({ text, title: "前の商品（改）", filledTitle: "前の商品" })).toEqual({
      url,
      title: "前の商品（改）",
    });
    expect(splitPastedCard({ text, title: "前の商品", filledTitle: "前の商品" })).toEqual({
      url,
      title,
    });
  });

  it("URL だけの貼り付けでは、前の商品の題名だけを消す", () => {
    const paste = { text: url, filledTitle: "前の商品" };
    expect(splitPastedCard({ ...paste, title: "前の商品" })).toEqual({ url, title: "" });
    expect(splitPastedCard({ ...paste, title: "自分の題名" })).toBeNull();
    expect(splitPastedCard({ ...paste, title: "" })).toBeNull();
  });
});

it("動画の URL だけを選ぶと、公式の埋め込みになる裸の URL を入れる", () => {
  const url = "https://www.youtube.com/watch?v=aaaaaaaaaaa&t=10s";
  expect(build(toCardInput({ selection: `${url}\n` }))).toBe(url);
});
