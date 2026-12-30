import { afterEach, describe, expect, it, vi } from "vitest";
import { externalFeeds } from "./external-feeds";
import { fetchExternalFeed } from "./fetch-external-feed";

const [zenn, note] = externalFeeds;

function item({
  link,
  title = "題名",
  pubDate = "Fri, 10 Oct 2025 05:44:33 GMT",
}: {
  link: string;
  title?: string;
  pubDate?: string;
}) {
  return `<item><title>${title}</title><description><![CDATA[<p>本文</p>]]></description><link>${link}</link><pubDate>${pubDate}</pubDate></item>`;
}

function rss({ items, prolog = "" }: { items: string; prolog?: string }) {
  return `<?xml version="1.0" encoding="UTF-8"?>${prolog}<rss version="2.0"><channel><title>feed</title><link>https://zenn.dev/utopi_a</link>${items}</channel></rss>`;
}

function stubFetch(...responses: Response[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const article = "https://zenn.dev/utopi_a/articles/a04a28d05fe325";

describe("fetchExternalFeed", () => {
  it("題名、URL、公開日、出典だけを返す", async () => {
    stubFetch(
      new Response(
        rss({
          items:
            item({ link: `${article}?utm_source=rss#top`, title: "<![CDATA[A & B <tsx>]]>" }) +
            item({
              link: "https://zenn.dev/utopi_a/articles/two",
              title: "&#x3042;&amp;&#12356;",
              pubDate: "Tue, 30 Jan 2024 20:50:25 +0900",
            }),
        }),
      ),
    );
    expect(await fetchExternalFeed({ feed: zenn })).toEqual([
      {
        url: article,
        source: "zenn",
        title: "A & B <tsx>",
        publishedAt: "2025-10-10T05:44:33.000Z",
      },
      {
        url: "https://zenn.dev/utopi_a/articles/two",
        source: "zenn",
        title: "あ&い",
        publishedAt: "2024-01-30T11:50:25.000Z",
      },
    ]);
  });

  it("自分の記事以外へのリンクを採らない", async () => {
    stubFetch(
      new Response(
        rss({
          items: [
            "https://note.com/utopia_biol/n/n64f897ef88ba",
            "https://note.com/someone/n/n1",
            "https://note.com.evil.example/utopia_biol/n/n1",
            "http://note.com/utopia_biol/n/n1",
            "https://user@note.com/utopia_biol/n/n1",
            "https://note.com/utopia_biol/n/../../someone",
            "javascript:alert(1)",
          ]
            .map((link) => item({ link }))
            .join(""),
        }),
      ),
    );
    expect((await fetchExternalFeed({ feed: note })).map(({ url }) => url)).toEqual([
      "https://note.com/utopia_biol/n/n64f897ef88ba",
    ]);
  });

  it.each([
    ["記事が 0 件", rss({ items: "" })],
    ["XML ではない", "<html><body>maintenance"],
    ["日付が壊れている", rss({ items: item({ link: article, pubDate: "soon" }) })],
    ["題名が空", rss({ items: item({ link: article, title: " " }) })],
    [
      "実体を定義している",
      rss({
        prolog: '<!DOCTYPE rss [<!ENTITY a "aaaaaaaaaa">]>',
        items: item({ link: article, title: "&a;&a;" }),
      }),
    ],
    ["1MB を超える", rss({ items: item({ link: article, title: "a".repeat(1_000_000) }) })],
  ])("%s なら失敗にする", async (_, body) => {
    stubFetch(new Response(body));
    await expect(fetchExternalFeed({ feed: zenn })).rejects.toThrow();
  });

  it("エラーの応答を失敗にする", async () => {
    stubFetch(new Response(rss({ items: item({ link: article }) }), { status: 503 }));
    await expect(fetchExternalFeed({ feed: zenn })).rejects.toThrow("503");
  });

  it("転送は同じ host の中だけ追う", async () => {
    const redirect = (location: string) =>
      new Response(null, { status: 301, headers: { location } });
    stubFetch(
      redirect("/utopi_a/feed?all=1"),
      new Response(rss({ items: item({ link: article }) })),
    );
    expect(await fetchExternalFeed({ feed: zenn })).toHaveLength(1);

    const fetchMock = stubFetch(redirect("https://evil.example/feed"));
    await expect(fetchExternalFeed({ feed: zenn })).rejects.toThrow("another host");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
