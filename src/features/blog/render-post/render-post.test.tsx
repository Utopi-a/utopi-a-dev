// @vitest-environment node
import { prerender } from "react-dom/static.edge";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { BlogPostKind, BlogProduct } from "@/features/blog/model";
import { renderPost } from "@/features/blog/render-post/render-post";

// 外部のサイトへの取得と DB だけを差し替える
const { getLinkMetadata, products } = vi.hoisted(() => {
  // 画像の読み込みが認証の設定を import し、値が無いと例外になる
  vi.stubEnv("BETTER_AUTH_SECRET", "test");
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost");
  return { getLinkMetadata: vi.fn(), products: new Map<string, unknown>() };
});
vi.mock("@/features/blog/embeds/metadata", () => ({ getLinkMetadata }));
vi.mock("@/features/blog/products/products", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/blog/products/products")>()),
  getProducts: async () => products,
}));

const shortUrl = "https://amzn.to/abc123";
const taggedUrl = "https://www.amazon.co.jp/dp/B000000000?tag=example-22";
const plainUrl = "https://www.amazon.co.jp/dp/B000000000";
const disclosure = "この記事には広告リンクが含まれます";

beforeEach(() => {
  vi.stubEnv("BLOG_AFFILIATE_ENABLED", "true");
  getLinkMetadata.mockResolvedValue(null);
});

afterEach(() => {
  vi.unstubAllEnvs();
  getLinkMetadata.mockReset();
  products.clear();
});

async function render({
  body,
  kind = "article",
  isPreview = false,
}: {
  body: string;
  kind?: BlogPostKind;
  isPreview?: boolean;
}) {
  const { content } = await renderPost({ kind, body, postId: isPreview ? null : "post-1" });
  const { prelude } = await prerender(content);
  const html = await new Response(prelude).text();
  const links = [...html.matchAll(/<a [^>]*>/g)].map(([tag]) => ({
    href: tag.match(/href="([^"]*)"/)?.[1].replaceAll("&amp;", "&"),
    rel: tag.match(/rel="([^"]*)"/)?.[1],
  }));
  return { html, links, disclosures: html.split(disclosure).length - 1 };
}

const fetchedUrls = () => getLinkMetadata.mock.calls.map(([{ href }]) => href);

describe("普通のリンクのカード", () => {
  test("取得した題名と画像を出し、元の URL へつなぐ", async () => {
    getLinkMetadata.mockResolvedValue({
      title: "<記事>の題名",
      description: "説明",
      image: "https://cdn.example/og.png",
      siteName: "例のサイト",
    });
    const { html, links, disclosures } = await render({
      body: "https://example.com/a?utm_source=x#b",
    });
    expect(html).toContain("&lt;記事&gt;の題名");
    expect(html).toContain('src="https://cdn.example/og.png"');
    expect(html).toContain('referrerPolicy="no-referrer"');
    expect(links).toEqual([{ href: "https://example.com/a?utm_source=x#b", rel: "noopener" }]);
    expect(fetchedUrls()).toEqual(["https://example.com/a"]);
    expect(disclosures).toBe(0);
  });

  test.each([
    ["https://github.com/vercel/next.js", "vercel/next.js", "github.com"],
    ["https://zenn.dev/utopi_a/articles/abc", "utopi_a/articles/abc", "zenn.dev"],
    ["https://ja.wikipedia.org/wiki/%E6%97%A5%E6%9C%AC", "wiki/日本", "ja.wikipedia.org"],
    ["https://example.com/%E0%A4", "%E0%A4", "example.com"],
    ["https://www.example.com", "example.com", "example.com"],
  ])("%s は、情報を取得できなくても URL から題名を作る", async (body, title, domain) => {
    getLinkMetadata.mockRejectedValue(new Error("down"));
    const { html } = await render({ body });
    expect(html).toContain(`aria-label="${title}（${domain}、新しいタブで開く）"`);
  });

  test.each([
    "https://example.com/a?token=secret",
    "https://example.com/a?id=abcdef",
    "https://example.com/a?id=1&key=2",
    "https://example.com:8443/a",
    "::ad[名前](https://example.com/a)",
    "[名前](https://example.com/a)",
    "文 https://example.com/a",
    shortUrl,
    taggedUrl,
    plainUrl,
  ])("%s は外部へ取得しに行かない", async (body) => {
    await render({ body });
    expect(getLinkMetadata).not.toHaveBeenCalled();
  });

  test("プレビューでは取得せず、同じカードを出す", async () => {
    const { html, links } = await render({ body: "https://example.com/a", isPreview: true });
    expect(getLinkMetadata).not.toHaveBeenCalled();
    expect(html).toContain("blog-link-card");
    expect(links).toHaveLength(1);
  });

  test.each([
    { kind: "article", limit: 8 },
    { kind: "short", limit: 2 },
  ] as const)("$kind で取得するのは $limit 件までで、残りも URL からカードを作る", async ({
    kind,
    limit,
  }) => {
    const urls = Array.from({ length: 12 }, (_, index) => `https://example.com/${index}`);
    const { links } = await render({ kind, body: urls.join("\n\n") });
    expect(getLinkMetadata).toHaveBeenCalledTimes(limit);
    // React は大きい出力で、取得前のカードと取得後のカードの両方を HTML に入れる
    expect([...new Set(links.map(({ href }) => href))]).toEqual(urls);
  });
});

describe("プレーヤーと明示したカード", () => {
  const video = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

  test("動画の URL は公式のプレーヤーにし、情報を取得しない", async () => {
    const { html } = await render({ body: video });
    expect(html).toContain("<iframe");
    expect(getLinkMetadata).not.toHaveBeenCalled();
  });

  test("下書きの動画は、押すまで外部を読み込まない", async () => {
    expect((await render({ body: video, isPreview: true })).html).not.toContain("<iframe");
  });

  test("::card は動画でも普通のカードにし、付けた名前を優先する", async () => {
    getLinkMetadata.mockResolvedValue({ title: "取得した題名" });
    const { html, links } = await render({ body: `::card[好きな動画](${video})` });
    expect(html).not.toContain("<iframe");
    expect(html).toContain("好きな動画");
    expect(html).not.toContain("取得した題名");
    expect(html).not.toContain("::card");
    expect(links).toEqual([{ href: video, rel: "noopener" }]);
  });

  test("名前の無い ::card は、取得した題名を使う", async () => {
    getLinkMetadata.mockResolvedValue({ title: "取得した題名" });
    expect((await render({ body: "::card[](https://example.com/a)" })).html).toContain(
      "取得した題名",
    );
  });
});

describe("広告リンク", () => {
  const sponsored = "sponsored nofollow noopener";

  test.each([
    ["URL だけの段落", shortUrl, shortUrl],
    ["提携の印が付いた商品ページ", taggedUrl, taggedUrl],
    ["名前付きの段落", `[充電器](${shortUrl})`, shortUrl],
    ["文の中", `良い [充電器](${shortUrl}) です`, shortUrl],
    ["引用の中", `> ${shortUrl}`, shortUrl],
    ["::card", `::card[充電器](${shortUrl})`, shortUrl],
    ["::ad を付けた知らない店", "::ad[充電器](https://shop.example/a)", "https://shop.example/a"],
  ])("%s は、URL を変えずに広告の印と表記を付ける", async (_name, body, href) => {
    const { html, links, disclosures } = await render({ body });
    expect(links).toEqual([{ href, rel: sponsored }]);
    expect(disclosures).toBe(1);
    expect(html.indexOf(disclosure)).toBeLessThan(html.indexOf(`href="`));
  });

  test("提携の印が無い商品ページと、URL を書いただけのコードは広告にしない", async () => {
    const { links, disclosures } = await render({ body: `${plainUrl}\n\n\`${shortUrl}\`` });
    expect(links).toEqual([{ href: plainUrl, rel: "noopener" }]);
    expect(disclosures).toBe(0);
  });

  test("登録した商品と登録していないリンクが混ざっても、表記は 1 度だけ出す", async () => {
    const product: BlogProduct = {
      id: "usb",
      name: "登録した商品",
      description: "",
      image: null,
      links: [{ provider: "店", url: "https://shop.example/usb", affiliate: true }],
      isArchived: false,
    };
    products.set(product.id, product);
    const body = `::product[usb]\n\n${shortUrl}\n\n[充電器](${taggedUrl})`;
    const { links, disclosures } = await render({ body });
    expect(links).toEqual(
      ["https://shop.example/usb", shortUrl, taggedUrl].map((href) => ({ href, rel: sponsored })),
    );
    expect(disclosures).toBe(1);
  });

  const adBody = [
    "前",
    shortUrl,
    `[充電器](${taggedUrl})`,
    `文の中の ${shortUrl} です`,
    `[${shortUrl}](${shortUrl})`,
    "::ad[](https://shop.example/a)",
    "::ad[ケーブル](https://shop.example/b)",
    "後",
  ].join("\n\n");

  test("広告を出さない設定では、公開ページに URL も表記も出さず、文章は残す", async () => {
    vi.stubEnv("BLOG_AFFILIATE_ENABLED", "false");
    const { html, links, disclosures } = await render({ body: adBody });
    expect(links).toEqual([]);
    expect(html).not.toMatch(/amzn|amazon\.co|shop\.example|example-22|広告/);
    expect(disclosures).toBe(0);
    const text = html.replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, "|");
    expect(text.split("|").filter(Boolean)).toEqual([
      "前",
      "充電器",
      "文の中の Amazon です",
      "Amazon",
      "ケーブル",
      "後",
    ]);
  });

  test("広告を出さない設定のプレビューでは、出ないことを段落ごとに知らせる", async () => {
    vi.stubEnv("BLOG_AFFILIATE_ENABLED", "false");
    const { html, links } = await render({ body: adBody, isPreview: true });
    expect(links).toEqual([]);
    expect(html.match(/公開ページに出ない広告リンク/g)).toHaveLength(6);
    expect(html.match(/data-block/g)).toHaveLength(8);
  });
});

test("広告を出さないとき、見出しの URL が目次やアンカーにも残らない", async () => {
  vi.stubEnv("BLOG_AFFILIATE_ENABLED", "false");
  const body = `## ${shortUrl}`;
  const { toc } = await renderPost({ kind: "article", body, postId: "post-1" });
  expect(toc).toMatchObject([{ text: "Amazon", id: "amazon" }]);
  const { html } = await render({ body });
  expect(html).not.toContain("amzn");
  expect(html).toContain("Amazon");
});

test("Amazon の参加表記は、タグを設定して Amazon の広告を載せた記事だけに出る", async () => {
  const statement = "適格販売により収入を得ています";
  vi.stubEnv("AMAZON_CREATORS_PARTNER_TAG", "example-22");
  expect((await render({ body: shortUrl })).html).toContain(statement);
  expect((await render({ body: plainUrl })).html).not.toContain(statement);
  expect((await render({ body: "::ad[傘](https://shop.example/test)" })).html).not.toContain(
    statement,
  );
  vi.stubEnv("AMAZON_CREATORS_PARTNER_TAG", undefined);
  expect((await render({ body: shortUrl })).html).not.toContain(statement);
});

test("通常 URL の公式埋め込みは公開してから読み込み、カード指定ならリンクを残す", async () => {
  const body = "https://speakerdeck.com/jnunemaker/atom";
  const src = "https://speakerdeck.com/player/31f86a9069ae0132dede22511952b5a3";
  expect((await render({ body, isPreview: true })).html).not.toContain("<iframe");
  expect(getLinkMetadata).not.toHaveBeenCalled();
  getLinkMetadata.mockResolvedValueOnce({
    embed: { provider: "Speaker Deck", size: "landscape", title: "スライド", src },
  });
  expect((await render({ body })).html).toContain(`src="${src}"`);
  expect(getLinkMetadata).toHaveBeenCalledWith({ href: body, preferCard: false });
  expect((await render({ body: `::card[資料](${body})` })).html).not.toContain("<iframe");
  expect(getLinkMetadata).toHaveBeenCalledWith({ href: body, preferCard: true });
});

test("Apple Music の提携リンクは公式プレーヤーと広告表記を両立する", async () => {
  const body = "https://music.apple.com/jp/album/example/1234567890?at=1000abc";
  const { html, links, disclosures } = await render({ body });
  expect(html).toContain('src="https://embed.music.apple.com/jp/album/example/1234567890"');
  expect(links).toEqual([{ href: body, rel: "sponsored nofollow noopener" }]);
  expect(disclosures).toBe(1);
  vi.stubEnv("BLOG_AFFILIATE_ENABLED", "false");
  expect((await render({ body })).html).not.toContain("music.apple.com");
});

test("SlideShare の番号付き URL は検索画面から貼っても通信なしで埋め込みになる", async () => {
  const body =
    "https://www.slideshare.net/slideshow/business-quotes-for-2011/6435157?from_search=1";
  const { html, links } = await render({ body });
  expect(html).toContain('src="https://www.slideshare.net/slideshow/embed_code/6435157"');
  expect(links[0].href).toBe(body);
  expect(getLinkMetadata).not.toHaveBeenCalled();
});

test("Yahoo!の広告は登録済みの商品ページからだけ画像を取り、短縮リンクを残す", async () => {
  const urls = ["nioujk", "ZmXFi7", "9aeZnn", "unknown", "nioujk?token=secret"].map(
    (code) => `https://yahoo.jp/${code}`,
  );
  const body = urls.map((url) => `::ad[商品](${url})`).join("\n\n");
  const image = "https://item-shopping.c.yimg.jp/i/n/autobacs_4560220592656";
  getLinkMetadata.mockResolvedValue({ image });
  await render({ body, isPreview: true });
  expect(fetchedUrls()).toEqual([]);
  const { html, links } = await render({ body });
  expect(fetchedUrls()).toEqual(["https://store.shopping.yahoo.co.jp/autobacs/4560220592656.html"]);
  expect(html.split(image)).toHaveLength(2);
  expect(links).toEqual(urls.map((href) => ({ href, rel: "sponsored nofollow noopener" })));
});

test("Amazon は通常の取得枠と分け、記事の後半にも画像を出して原稿のリンクを保つ", async () => {
  vi.stubEnv("AMAZON_CREATORS_CLIENT_ID", "test");
  vi.stubEnv("AMAZON_CREATORS_CLIENT_SECRET", "test");
  vi.stubEnv("AMAZON_CREATORS_PARTNER_TAG", "example-22");
  const urls = Array.from(
    { length: 41 },
    (_, i) =>
      `https://www.amazon.co.jp/dp/B0000000${String(i).padStart(2, "0")}/ref=nosim?tag=example-22`,
  );
  const body = [...urls, "::ad[シート](https://yahoo.jp/nioujk)"].join("\n\n");
  const request = vi.fn(async (url: string, init: RequestInit) => {
    if (url === "https://api.amazon.co.jp/auth/o2/token")
      return Response.json({ access_token: "test", expires_in: 3600 });
    const items = JSON.parse(String(init.body)).itemIds.map((asin: string) => ({
      asin,
      detailPageURL: `https://www.amazon.co.jp/dp/${asin}?tag=example-22&linkCode=ogi`,
      images: { primary: { large: { url: `https://m.media-amazon.com/images/I/${asin}.jpg` } } },
    }));
    return Response.json({ itemsResult: { items } });
  });
  vi.stubGlobal("fetch", request);
  try {
    await render({ body, isPreview: true });
    expect(request).not.toHaveBeenCalled();
    const { html, links } = await render({ body });
    expect(html).toContain("https://m.media-amazon.com/images/I/B000000039.jpg");
    expect(html).not.toContain("https://m.media-amazon.com/images/I/B000000040.jpg");
    expect([...new Set(links.map(({ href }) => href))]).toEqual([
      ...urls,
      "https://yahoo.jp/nioujk",
    ]);
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      "https://api.amazon.co.jp/auth/o2/token",
      ...Array(4).fill("https://creatorsapi.amazon/catalog/v1/getItems"),
    ]);
    expect(fetchedUrls()).toEqual([
      "https://store.shopping.yahoo.co.jp/autobacs/4560220592656.html",
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("Yahoo!の広告で原稿に指定した商品ページだけを参照する", async () => {
  const href = "https://yahoo.jp/newLink";
  const page = "https://store.shopping.yahoo.co.jp/shop/item-1.html";
  const body = `::ad[新商品](${href} "${page}")`;
  await render({ body, isPreview: true });
  expect(fetchedUrls()).toEqual([]);
  const { links } = await render({ body });
  expect(fetchedUrls()).toEqual([page]);
  expect(links).toEqual([{ href, rel: "sponsored nofollow noopener" }]);
});

test.each([
  "https://127.0.0.1/shop/item.html",
  "https://store.shopping.yahoo.co.jp.evil.com/shop/item.html",
  "https://store.shopping.yahoo.co.jp/shop/item.html?token=secret",
  "https://user@store.shopping.yahoo.co.jp/shop/item.html",
  "https://yahoo.jp/nioujk",
  "https://www.amazon.co.jp/dp/B075W75QC1",
])("広告の画像取得先に %s を指定しても外部へ送らない", async (page) => {
  await render({ body: `::ad[商品](https://yahoo.jp/newLink "${page}")` });
  expect(fetchedUrls()).toEqual([]);
});
