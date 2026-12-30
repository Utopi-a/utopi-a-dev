import { XMLParser, XMLValidator } from "fast-xml-parser";
import { describe, expect, it } from "vitest";
import type { PublicPostSummary } from "@/features/blog/model";
import { siteMetadataConfig } from "@/features/portfolio/site-metadata";
import { buildBlogFeed } from "./build-blog-feed";

const article: PublicPostSummary = {
  id: "1",
  kind: "article",
  slug: "20261230-abc123",
  title: 'A & B <script> "q"\u0008\uFFFE',
  excerpt: "概要 ]]> &amp;",
  tags: ["C&C"],
  shortBody: null,
  publishedAt: "2026-12-30T03:00:00.000Z",
  updatedAt: "2026-12-30T03:00:00.000Z",
};

function parseItems(xml: string) {
  expect(XMLValidator.validate(xml)).toBe(true);
  return new XMLParser({ isArray: (name) => name === "item" }).parse(xml).rss.channel.item;
}

describe("buildBlogFeed", () => {
  it("記号を逃がし、XML に書けない文字を除く", () => {
    const xml = buildBlogFeed({ posts: [article] });
    expect(parseItems(xml)).toEqual([
      {
        title: 'A & B <script> "q"',
        link: `${siteMetadataConfig.siteUrl}/blog/20261230-abc123`,
        guid: `${siteMetadataConfig.siteUrl}/blog/20261230-abc123`,
        pubDate: "Wed, 30 Dec 2026 03:00:00 GMT",
        description: "概要 ]]> &amp;",
        category: "C&C",
      },
    ]);
  });

  it("題名の無い短文は本文の書き出しを題名にする", () => {
    const body = `**充電器**の話。${"長".repeat(60)}`;
    const xml = buildBlogFeed({
      posts: [{ ...article, kind: "short", title: "", excerpt: "", tags: [], shortBody: body }],
    });
    const [item] = parseItems(xml);
    expect(item.title).toMatch(/^充電器の話。長+…$/);
    expect(item.description).toBe(`充電器の話。${"長".repeat(60)}`);
  });
});
