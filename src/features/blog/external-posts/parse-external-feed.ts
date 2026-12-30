import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import type { ExternalFeed } from "@/features/blog/external-posts/external-feeds";
import type { ExternalPost } from "@/features/blog/model";

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  isArray: (tagName) => tagName === "item",
  // 数値文字参照（&#x3042; など）を戻すために要る
  htmlEntities: true,
  processEntities: { enabled: true, maxTotalExpansions: 20_000, maxExpandedLength: 1_000_000 },
  maxNestedTags: 20,
});

const documentSchema = z.object({
  rss: z.object({ channel: z.object({ item: z.array(z.record(z.string(), z.unknown())) }) }),
});

const itemSchema = z.object({
  title: z
    .string()
    .transform((title) => title.replace(/[\p{Cc}\s]+/gu, " ").trim())
    .pipe(z.string().min(1).max(500)),
  pubDate: z.string().transform((value, context) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      context.addIssue({ code: "custom", message: "invalid pubDate" });
      return z.NEVER;
    }
    return date.toISOString();
  }),
});

function toPostUrl({ link, feed }: { link: unknown; feed: ExternalFeed }): string | null {
  if (typeof link !== "string" || !URL.canParse(link.trim())) return null;
  const url = new URL(link.trim());
  url.search = "";
  url.hash = "";
  return feed.postUrlPattern.test(url.href) ? url.href : null;
}

/** 読めない XML では例外を投げる。自分の記事なのに題名か日付が壊れていれば、消えた記事と取り違えないよう全体を失敗にする。 */
export function parseExternalFeed({ xml, feed }: { xml: string; feed: ExternalFeed }) {
  // 実体を定義できるのは DOCTYPE だけなので、含む文書は読まない
  if (/<!DOCTYPE/i.test(xml)) throw new Error("feed must not contain DOCTYPE");
  const { rss } = documentSchema.parse(parser.parse(xml, true));
  const posts = new Map<string, ExternalPost>();
  for (const item of rss.channel.item) {
    const url = toPostUrl({ link: item.link, feed });
    if (!url) continue;
    const { title, pubDate } = itemSchema.parse(item);
    posts.set(url, { url, source: feed.source, title, publishedAt: pubDate });
  }
  if (posts.size === 0) throw new Error("feed has no posts");
  return [...posts.values()];
}
