import { toPlainText } from "@/features/blog/markdown/plain-text";
import type { PublicPostSummary } from "@/features/blog/model";
import { buildPostUrl } from "@/features/blog/public-view/post-metadata";
import { getPostTitle } from "@/features/blog/public-view/post-text";
import { siteMetadataConfig } from "@/features/portfolio/site-metadata";

const xmlEntities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

function escapeXml({ text }: { text: string }) {
  return (
    text
      // XML 1.0 で書けない文字は、参照にしても読み手が文書ごと拒否する
      .replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, "")
      .replace(/[&<>"']/g, (character) => xmlEntities[character])
  );
}

export function buildBlogFeed({ posts }: { posts: PublicPostSummary[] }) {
  const { siteUrl, applicationName, lang } = siteMetadataConfig;
  const items = posts.map((post) => {
    const url = buildPostUrl({ post });
    const body = post.shortBody ?? "";
    const description = post.excerpt || toPlainText({ body });
    return [
      "<item>",
      `<title>${escapeXml({ text: getPostTitle({ post: { ...post, body } }) })}</title>`,
      `<link>${escapeXml({ text: url })}</link>`,
      `<guid isPermaLink="true">${escapeXml({ text: url })}</guid>`,
      `<pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate>`,
      ...(description ? [`<description>${escapeXml({ text: description })}</description>`] : []),
      ...post.tags.map((tag) => `<category>${escapeXml({ text: tag })}</category>`),
      "</item>",
    ].join("\n");
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "<channel>",
    `<title>ブログ | ${applicationName}</title>`,
    `<link>${siteUrl}/blog</link>`,
    `<description>${escapeXml({ text: siteMetadataConfig.creator })}のブログ</description>`,
    `<language>${lang}</language>`,
    `<atom:link href="${siteUrl}/blog/feed.xml" rel="self" type="application/rss+xml"/>`,
    ...items,
    "</channel>",
    "</rss>",
    "",
  ].join("\n");
}
