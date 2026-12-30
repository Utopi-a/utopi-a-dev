import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { renderMarkdown } from "@/features/blog/markdown/render-markdown";
import { splitBlocks } from "@/features/blog/markdown/split-blocks";
import type { BlogImage, BlogPostKind } from "@/features/blog/model";

const imageId = "0b6f3f0e-6a52-4c0e-9d5c-5a5f7f1f2a11";
const missingId = "1c6f3f0e-6a52-4c0e-9d5c-5a5f7f1f2a22";
const images = new Map<string, BlogImage>([
  [imageId, { id: imageId, width: 1600, height: 900, widths: [640, 1600] }],
]);

function renderBody(body: string, options: { kind?: BlogPostKind; idPrefix?: string } = {}) {
  const { content, toc } = renderMarkdown({
    kind: options.kind ?? "article",
    body,
    images,
    renderProduct: ({ productId }) => <span>商品 {productId}</span>,
    idPrefix: options.idPrefix,
  });
  const { container } = render(<div>{content}</div>);
  return { root: container.firstElementChild as HTMLElement, toc };
}

describe("改行", () => {
  test("記事では 1 つの改行を改行にせず、短文では改行にする", () => {
    expect(renderBody("一行目\n二行目").root.querySelector("br")).toBeNull();
    expect(renderBody("一行目\n二行目", { kind: "short" }).root.querySelector("br")).not.toBeNull();
  });

  test("記事でも行末の空白 2 つは改行にする", () => {
    expect(renderBody("一行目  \n二行目").root.querySelector("br")).not.toBeNull();
  });
});

describe("日本語の文でよく出る記号", () => {
  test.each([
    "10:30 に集合",
    "気温は 10~20 度、夜は 5~8 度",
    "$5 と $10 の差",
    "$5は安いが$10は高い",
    ":smile: ::note::",
  ])("%s をそのまま出す", (body) => {
    const { root } = renderBody(body);
    expect(root.textContent).toBe(body);
    expect(root.querySelector("p")?.children).toHaveLength(0);
  });

  test("金額とみなした $ の間にあるリンクと強調を失わない", () => {
    const { root } = renderBody("$5 の [店](/shop) と **安い** $10");
    expect(within(root).getByRole("link", { name: "店" })).toHaveAttribute("href", "/shop");
    expect(root.querySelector("strong")).toHaveTextContent("安い");
  });
});

describe("安全性", () => {
  test.each([
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(1)>",
    '文中の <a href="javascript:alert(1)" onclick="x()">押す</a> です',
    "<!-- 見えないメモ -->",
    "<iframe src='https://example.com'></iframe>",
    "<svg/onload=alert(1)>",
  ])("生の HTML %s を実行せず、文字として残す", (body) => {
    const { root } = renderBody(body);
    expect(root).toHaveTextContent(body);
    expect(root.querySelector("script, img, iframe, svg, [onclick], [onerror]")).toBeNull();
    expect(root.querySelector('a[href^="javascript"]')).toBeNull();
  });

  test.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "<java\tscript:alert(1)>",
    "java&#x0A;script:alert(1)",
    "&#106;avascript:alert(1)",
    "javascript&colon;alert(1)",
    "&#1;javascript:alert(1)",
    "<  javascript:alert(1)>",
    "data:text/html,<b>x</b>",
    "vbscript:x",
    "file:///etc/passwd",
    "//evil.example/x",
  ])("リンク先 %s へ移動できない", (url) => {
    for (const body of [`[押す](${url})`, `[押す][r]\n\n[r]: ${url}`]) {
      const { root } = renderBody(body);
      for (const link of root.querySelectorAll("a")) {
        const href = link.getAttribute("href");
        if (href === null) continue;
        const { protocol, host } = new URL(href, "https://site.example/blog/x");
        expect({ protocol, host }).toEqual({ protocol: "https:", host: "site.example" });
      }
    }
  });

  test.each([
    "https://example.com/a",
    "HTTPS://example.com/a",
    "http://example.com",
    "mailto:a@example.com",
    "/work?a=1#b",
    "?q=1",
    "#a",
  ])("リンク先 %s は使える", (url) => {
    const { root } = renderBody(`[押す](${url})`);
    expect(root.querySelector("a")?.getAttribute("href")?.toLowerCase()).toBe(url.toLowerCase());
  });

  test.each([
    "data:image/svg+xml,%3Csvg%20onload=alert(1)%3E",
    "javascript:alert(1)",
    "http://example.com/a.png",
    "/api/secret",
    `/blog/media/${imageId}/../../x`,
  ])("画像 %s を読み込まず、代わりの文字を出す", (url) => {
    const { root } = renderBody(`![写真](<${url}>)`);
    expect(root.querySelector("img")).toBeNull();
    expect(root).toHaveTextContent("画像が見つかりません: 写真");
  });

  test("数式からリンクや画像や属性を作れない", () => {
    const { root } = renderBody(
      String.raw`$\href{javascript:alert(1)}{x}$ $\url{javascript:alert(1)}$ $\includegraphics{https://e.example/a.png}$ $\htmlData{a=b}{x}$`,
    );
    expect(root.querySelector("a, img, [href], [src], [data-a]")).toBeNull();
  });

  test.each([
    "<script>",
    "../x",
    "A B",
    '"onload="x',
    "x".repeat(61),
  ])("不正な商品の id %s は商品にしない", (id) => {
    const body = `::product[${id}]`;
    const { root } = renderBody(body);
    expect(root).toHaveTextContent(body);
    expect(root).not.toHaveTextContent("商品 ");
    expect(root.querySelector("script")).toBeNull();
  });
});

test.each([
  ["foo/bar", "/blog/foo/bar"],
  ["./other-post#節", "/blog/other-post#%E7%AF%80"],
  ["../work", "/work"],
  ["../../../work", "/work"],
])("相対リンク %s は、どのページに出しても /blog/ を基準にした %s を指す", (url, expected) => {
  expect(renderBody(`[次](${url})`).root.querySelector("a")).toHaveAttribute("href", expected);
});

describe("画像", () => {
  test("自前の画像に寸法と幅ごとの URL を付ける", () => {
    renderBody(`![机の写真](/blog/media/${imageId})`);
    const image = screen.getByRole("img", { name: "机の写真" });
    expect(image).toHaveAttribute("width", "1600");
    expect(image).toHaveAttribute("height", "900");
    expect(image).toHaveAttribute(
      "srcset",
      `/blog/media/${imageId}/640 640w, /blog/media/${imageId}/1600 1600w`,
    );
    expect(image).toHaveAttribute("loading", "lazy");
    expect(image).toHaveAttribute("decoding", "async");
  });

  test("登録の無い自前の画像は、見つからないことと代替テキストを出す", () => {
    const { root } = renderBody(`![机の写真](/blog/media/${missingId})`);
    expect(root.querySelector("img")).toBeNull();
    expect(root).toHaveTextContent("画像が見つかりません: 机の写真");
  });

  test("外部の画像には参照元を送らない", () => {
    renderBody("![外部](https://example.com/a.png)");
    const image = screen.getByRole("img", { name: "外部" });
    expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(image).toHaveAttribute("loading", "lazy");
  });

  test("題のある画像は、リンク付きや参照形式でも説明付きの図になる", () => {
    const { root } = renderBody(
      `[![a](/blog/media/${imageId} "図 1")](/work)\n\n![b][i]\n\n[i]: https://example.com/b.png "図 2"`,
    );
    const figures = within(root).getAllByRole("figure");
    expect(figures.map((figure) => figure.querySelector("figcaption")?.textContent)).toEqual([
      "図 1",
      "図 2",
    ]);
    expect(root.querySelector("p figure")).toBeNull();
  });

  test("続けて書いた題付きの画像は、それぞれの図になる", () => {
    const url = `/blog/media/${imageId}`;
    const { root } = renderBody(`![a](${url} "図 1")\n![b](${url} "図 2")`);
    expect(within(root).getAllByRole("figure")).toHaveLength(2);
    expect(root.querySelectorAll("[data-block]")).toHaveLength(1);
  });
});

describe("商品", () => {
  test("1 段落が商品だけのとき描画する", () => {
    const { root } = renderBody("前\n\n::product[usb-tester]\n\n後");
    expect(root).toHaveTextContent("商品 usb-tester");
  });

  test("同じ名前の link 定義があっても商品として扱う", () => {
    const { root } = renderBody("::product[usb]\n\n[usb]: https://example.com");
    expect(root).toHaveTextContent("商品 usb");
  });

  test.each([
    "文の中の ::product[usb]",
    "`::product[usb]`",
    "```\n::product[usb]\n```",
    "    ::product[usb]",
    "::product[a]\n::product[b]",
    "\\::product[usb]",
  ])("%j は商品にしない", (body) => {
    expect(renderBody(body).root).not.toHaveTextContent("商品 ");
  });
});

describe("リンクの置き換え", () => {
  const url = "https://example.com/a";

  function renderLinks(body: string, options: { kind?: BlogPostKind } = {}) {
    const { content } = renderMarkdown({
      kind: options.kind ?? "article",
      body,
      images,
      renderProduct: ({ productId }) => <span>商品 {productId}</span>,
      resolveLink: ({ href, label, card, isStandalone }) => {
        if (href.includes("hidden")) return { type: "unlink", name: "店", note: "（注）" };
        if (href.includes("ad.example")) return { type: "link", rel: ["sponsored"] };
        if (!isStandalone || (label !== undefined && !card)) return null;
        return {
          type: "embed",
          content: href.includes("empty") ? null : `[${card ?? "url"} ${label ?? ""} ${href}]`,
        };
      },
    });
    const { container } = render(<div>{content}</div>);
    const root = container.firstElementChild as HTMLElement;
    const embeds = [...root.querySelectorAll(".blog-embed")].map(({ textContent }) => textContent);
    return { root, embeds };
  }

  test.each([
    ["URL だけの段落", url],
    ["山括弧で囲んだ URL", `<${url}>`],
    ["前後の空白", `  ${url}  `],
  ])("%s を埋め込みにし、段落の番号を引き継ぐ", (_name, source) => {
    const { root, embeds } = renderLinks(`前\n\n${source}\n\n後`);
    expect(embeds).toEqual([`[url  ${url}]`]);
    expect([...root.children].map((element) => element.getAttribute("data-block"))).toEqual([
      "0",
      "1",
      "2",
    ]);
    expect(root.querySelector('[data-block="1"]')).toHaveClass("blog-embed");
  });

  test.each([
    `文の中の ${url} です`,
    `${url} ${url}`,
    `\`${url}\``,
    `\`\`\`\n${url}\n\`\`\``,
    `    ${url}`,
    String.raw`https\://example.com/a`,
    `- ${url}`,
    `> ${url}`,
    `# ${url}`,
    `[名前](${url})`,
    `**${url}**`,
    "http://example.com/a",
    "https://user:pass@example.com/a",
    "/blog/a",
    `[a]: ${url}`,
    `<iframe src="${url}"></iframe>`,
    `文\n${url}`,
  ])("記事の %j は埋め込みにせず、resolveLink が無いときと同じに描画する", (body) => {
    const { root, embeds } = renderLinks(body);
    expect(embeds).toEqual([]);
    expect(root.innerHTML).toBe(renderBody(body).root.innerHTML);
  });

  test("URL だけの行が続くと、1 つの段落の番号の下にそれぞれ埋め込む", () => {
    const { root, embeds } = renderLinks(`${url}\n${url}2`);
    expect(embeds).toEqual([`[url  ${url}]`, `[url  ${url}2]`]);
    expect(root.querySelectorAll("[data-block]")).toHaveLength(1);
  });

  test("短文では、文に続く URL だけの行を埋め込み、文の改行を残す", () => {
    const { root, embeds } = renderLinks(`一行目\n二行目\n${url}\n三行目`, { kind: "short" });
    expect(embeds).toEqual([`[url  ${url}]`]);
    const [first, last] = root.querySelectorAll("p");
    expect(first.querySelectorAll("br")).toHaveLength(1);
    expect(first).toHaveTextContent("一行目二行目");
    expect(last).toHaveTextContent("三行目");
    expect(root.querySelectorAll("[data-block]")).toHaveLength(1);
  });

  test("短文でも、文の中の URL や名前付きリンクの行は変えない", () => {
    const body = `見て ${url}\n[名前](${url})`;
    const { root, embeds } = renderLinks(body, { kind: "short" });
    expect(embeds).toEqual([]);
    expect(root.innerHTML).toBe(renderBody(body, { kind: "short" }).root.innerHTML);
  });

  test("短文では、名前付きリンクの行を残したまま、URL だけの行を埋め込む", () => {
    const { root, embeds } = renderLinks(`[名前](${url})\n${url}`, { kind: "short" });
    expect(embeds).toEqual([`[url  ${url}]`]);
    expect(within(root).getByRole("link", { name: "名前" })).toHaveAttribute("href", url);
  });

  test("中身の無い埋め込みは、段落ごと出さない", () => {
    const { root } = renderLinks("前\n\nhttps://example.com/empty\n\n後");
    expect(root.children).toHaveLength(2);
  });

  test("引用や脚注のリンクにも rel を付け、装飾を残してリンクを外す", () => {
    const { root } = renderLinks(
      "> [**強**調](https://ad.example/)\n\n[**太**字](https://hidden.example/) https://hidden.example/x と[^1]\n\n[^1]: https://ad.example/note",
    );
    const sponsored = [...root.querySelectorAll('a[rel="sponsored"]')];
    expect(sponsored.map((link) => link.getAttribute("href"))).toEqual([
      "https://ad.example/",
      "https://ad.example/note",
    ]);
    expect(root.innerHTML).not.toContain("hidden.example");
    expect(root).toHaveTextContent("太字（注） 店（注） と");
    expect(root.querySelectorAll("strong")).toHaveLength(2);
  });

  test.each([
    [`::card[名前](${url})`, `[card 名前 ${url}]`],
    [`::ad[**名**前](<${url}>)`, `[ad 名前 ${url}]`],
    [`::card[](${url})`, `[card  ${url}]`],
  ])("%s をカードにする", (body, expected) => {
    expect(renderLinks(body).embeds).toEqual([expected]);
  });

  test.each([
    `文 ::card[名前](${url})`,
    `::card[名前](${url}) 文`,
    `::card [名前](${url})`,
    `::CARD[名前](${url})`,
    String.raw`\::card[名前](https://example.com/a)`,
    `\`::ad[名前](${url})\``,
    `- ::ad[名前](${url})`,
    "::card[名前](http://example.com/a)",
    "::card[名前](javascript:alert(1))",
    `::card<${url}>`,
  ])("%s はカードにしない", (body) => {
    expect(renderLinks(body).embeds).toEqual([]);
  });
});

describe("見出し", () => {
  test("h1 を h2 に下げ、日本語の id と重複の番号を付ける", () => {
    const { root, toc } = renderBody("# はじめに\n\n## はじめに\n\n### 80W、本当？\n\n#### 深い段");
    expect(root.querySelector("h1")).toBeNull();
    expect(toc).toEqual([
      { id: "はじめに", text: "はじめに", depth: 2 },
      { id: "はじめに-1", text: "はじめに", depth: 2 },
      { id: "80w本当", text: "80W、本当？", depth: 3 },
    ]);
    for (const { id } of toc) {
      const heading = document.getElementById(id) as HTMLElement;
      const link = within(heading).getByRole("link");
      expect(decodeURIComponent(link.getAttribute("href") ?? "")).toBe(`#${id}`);
    }
  });

  test("番号付きの id が、元からある見出しの id と重ならない", () => {
    const { toc } = renderBody("## a\n\n## a-1\n\n## a\n\n## ！？\n\n## 🎉");
    expect(toc.map(({ id }) => id)).toEqual(["a", "a-1", "a-2", "section", "section-1"]);
  });

  test("脚注の見出しを目次に入れない", () => {
    expect(renderBody("## 本題\n\n文[^1]\n\n[^1]: 注").toc.map(({ text }) => text)).toEqual([
      "本題",
    ]);
  });
});

test("実際の DOM で、目次、見出し、脚注、本文のページ内リンクがすべて別々の要素に着地する", () => {
  const { root, toc } = renderBody(
    "## 読み方\n\n[a](#読み方) [b](#読み方-1) 文[^x]と[^日本語]と[^x]\n\n### 読み方\n\n## `code` と **太字**\n\n[^x]: 注\n\n[^日本語]: 注",
  );
  const ids = [...root.querySelectorAll("[id]")].map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(toc.map(({ id }) => root.querySelector(`[id="${id}"]`)?.tagName)).toEqual([
    "H2",
    "H3",
    "H2",
  ]);
  const links = [...root.querySelectorAll('a[href^="#"]')];
  expect(links).toHaveLength(2 + 3 + 3 + 3);
  for (const link of links) {
    const fragment = link.getAttribute("href")?.slice(1) ?? "";
    expect(ids.includes(fragment) || ids.includes(decodeURIComponent(fragment)), fragment).toBe(
      true,
    );
  }
});

describe("脚注", () => {
  const body = "文[^注]と再び[^注]\n\n## 節\n\n[節へ](#節)\n\n[^注]: 補足";

  test("本文と脚注を日本語の名前で行き来できる", () => {
    const { root } = renderBody(body);
    expect(within(root).getByRole("heading", { name: "脚注" })).toBeInTheDocument();
    const back = within(root).getByRole("link", { name: "本文の脚注 1 へ戻る" });
    const reference = within(root).getAllByRole("link", { name: "1" })[0];
    expect(document.getElementById(back.getAttribute("href")?.slice(1) ?? "")).toBe(reference);
    expect(
      document.getElementById(reference.getAttribute("href")?.slice(1) ?? ""),
    ).toHaveTextContent("補足");
  });

  test("prefix を変えて並べると id が重ならず、ページ内リンクも自分の本文を指す", () => {
    const all = ["a-", "b-"].map((idPrefix) => {
      const { root } = renderBody(body, { kind: "short", idPrefix });
      const ids = [...root.querySelectorAll("[id]")].map(({ id }) => id);
      for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
        const fragment = link.getAttribute("href")?.slice(1) ?? "";
        expect(ids.includes(fragment) || ids.includes(decodeURIComponent(fragment))).toBe(true);
      }
      for (const element of root.querySelectorAll("[aria-describedby]")) {
        expect(ids).toContain(element.getAttribute("aria-describedby"));
      }
      return ids;
    });
    expect(all[0].length).toBeGreaterThan(3);
    expect(new Set(all.flat()).size).toBe(all.flat().length);
  });
});

describe("コード、表、リスト、数式", () => {
  test("言語名を出し、色分けする", () => {
    const { root } = renderBody("```ts\nconst a = 1;\n```");
    expect(root.querySelector(".blog-code")).toHaveTextContent("ts");
    expect(root.querySelector(".hljs-keyword")).toHaveTextContent("const");
  });

  test("知らない言語でも、書いたとおりに出す", () => {
    expect(renderBody("```nazo\na <b>\n```").root.querySelector("pre")?.textContent).toBe(
      "a <b>\n",
    );
  });

  test("コードをコピーし、できないときは失敗を伝える", async () => {
    const user = userEvent.setup();
    renderBody("```ts\nconst a = 1;\n```");
    await user.click(screen.getByRole("button", { name: "コピー" }));
    expect(await screen.findByText("コピーしました")).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe("const a = 1;\n");

    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    await user.click(screen.getByRole("button", { name: "コピー" }));
    expect(await screen.findByText("コピーできませんでした")).toBeInTheDocument();
  });

  test("表をスクロールできる枠に入れ、列の揃えを保つ", () => {
    const { root } = renderBody("| 名前 | 値 |\n| --- | ---: |\n| a | 1 |");
    expect(within(root).getByRole("group", { name: "表" })).toContainElement(
      within(root).getByRole("table"),
    );
    expect(within(root).getByRole("cell", { name: "1" })).toHaveStyle({ textAlign: "right" });
  });

  test("タスクの checkbox は操作できず、項目の名前を持つ", () => {
    renderBody("- [x] 電圧を **測る**\n  - [ ] 記録する\n\n- [ ] 直す");
    const boxes = ["電圧を 測る", "記録する", "直す"].map((name) =>
      screen.getByRole("checkbox", { name }),
    );
    for (const box of boxes) expect(box).toBeDisabled();
    expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([true, false, false]);
  });

  test("数式を MathML だけで出し、書き間違えても本文を壊さない", () => {
    const { root } = renderBody("質量 $E=mc^2$ と\n\n$$\n\\frac{1}{2}\n$$\n\n$\\frac{$ の後");
    expect(root.querySelector("math mfrac")).not.toBeNull();
    expect(root.querySelector(".katex-html")).toBeNull();
    expect(root).toHaveTextContent("の後");
  });
});

describe("ブロックの番号", () => {
  const body = [
    "# 題",
    "段落",
    "[link]: https://example.com",
    "- a\n- b",
    "[^1]: 注",
    "```js\n1\n\n2\n```",
    "::product[usb]",
    "| a |\n| - |\n| 1 |",
    "$$\nx\n\ny\n$$",
    "```math\nx\n```",
    "<div>\n\n段落",
    "> 引用[^1]",
    "---",
    `![a](/blog/media/${imageId} "図")`,
  ].join("\n\n");

  test("要素の番号が splitBlocks と一致し、描画しない定義の番号は欠ける", () => {
    const { root } = renderBody(body);
    const blocks = splitBlocks({ body });
    expect(blocks.map(({ index }) => index)).toEqual(blocks.map((_, index) => index));
    const rendered = [...root.children].flatMap((element) =>
      element.hasAttribute("data-block") ? [Number(element.getAttribute("data-block"))] : [],
    );
    const definitions = blocks.filter(({ source }) => /^\[.*\]:/.test(source));
    expect(definitions).toHaveLength(2);
    expect(rendered).toEqual(
      blocks.filter((block) => !definitions.includes(block)).map(({ index }) => index),
    );
    expect(root.querySelectorAll("[data-block]")).toHaveLength(rendered.length);

    const find = (text: string) => blocks.find(({ source }) => source.includes(text))?.index;
    const element = (text: string) => root.querySelector(`[data-block="${find(text)}"]`);
    expect(element("引用")?.tagName).toBe("BLOCKQUOTE");
    expect(element("::product")).toHaveTextContent("商品 usb");
    expect(element("| a |")?.querySelector("table")).not.toBeNull();
    expect(element("```js")?.querySelector("pre")).toHaveTextContent("1 2");
    expect(element("```math")?.querySelector("math")).not.toBeNull();
    expect(element("$$")?.querySelector("math")).not.toBeNull();
    expect(element("<div>")).toHaveTextContent("<div>");
  });

  test("CRLF と絵文字があっても原文を正しく切り出す", () => {
    expect(
      splitBlocks({ body: "😀 一\r\n\r\n\t二\r\n\r\n三" }).map(({ source }) => source.trim()),
    ).toEqual(["😀 一", "二", "三"]);
  });
});

describe("極端な入力", () => {
  const size = 200_000;
  const cases = {
    引用の入れ子: ">".repeat(size),
    空白付きの引用の入れ子: "> ".repeat(size / 2),
    リストの入れ子: `${"- ".repeat(size / 2)}a`,
    字下げのリストの入れ子: Array.from({ length: 600 }, (_, i) => `${" ".repeat(i)}- a`).join("\n"),
    強調の連続: `${"*".repeat(size / 2)}a${"*".repeat(size / 2)}`,
    強調の入れ子: "**a *b ".repeat(1_300) + "c* d** ".repeat(1_300),
    開く角括弧: "[".repeat(size),
    閉じる角括弧: "]".repeat(size),
    角括弧の対: "[".repeat(size / 2) + "]".repeat(size / 2),
    画像の入れ子: "![".repeat(1_900) + "](b)".repeat(1_900),
    閉じないリンク: "[a](".repeat(size / 4),
    長い本文: "日本語の本文です。\n\n".repeat(size / 11),
  };

  test.each(Object.entries(cases))(
    "%s を数秒で描画し、文字を失わない",
    (_name, body) => {
      const start = performance.now();
      const { content } = renderMarkdown({
        kind: "article",
        body,
        images,
        renderProduct: () => null,
      });
      const html = renderToStaticMarkup(content);
      expect(performance.now() - start).toBeLessThan(10_000);
      expect(html).not.toMatch(/[\ufdd0-\ufdef]/);
      expect(html.length).toBeGreaterThan(0);
    },
    20_000,
  );

  test("未完の脚注にバックスラッシュと英字が続いても文字を保つ", () => {
    const source = `[^${"\\a".repeat(99_999)}`;
    const { root } = renderBody(source);
    expect(root.textContent).toBe(source);
  });

  test("記号の多い本文でも、コードの中の文字を変えない", () => {
    const code = "[*_~]".repeat(2_000);
    const { root } = renderBody(`\`\`\`json\n${code}\n\`\`\``);
    expect(root.querySelector("pre")?.textContent).toBe(`${code}\n`);
  });
});
