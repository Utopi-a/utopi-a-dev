import { describe, expect, it } from "vitest";
import type { PublicPost } from "@/features/blog/model";
import { buildPostJsonLd, buildPostMetadata } from "./post-metadata";

const post: PublicPost = {
  id: "1",
  kind: "article",
  slug: "20261230-abc123",
  title: "</script><script>alert(1)</script>",
  excerpt: "",
  body: "# 見出し\n\n本文の**書き出し**。",
  tags: ["充電"],
  publishedAt: "2026-12-30T03:00:00.000Z",
  updatedAt: "2026-12-31T03:00:00.000Z",
  assetIds: [],
  productIds: [],
};

describe("buildPostJsonLd", () => {
  it("題名に script の閉じタグがあっても要素を閉じない", () => {
    const json = buildPostJsonLd({ post });
    expect(json).not.toContain("<");
    expect(JSON.parse(json)).toMatchObject({
      "@type": "BlogPosting",
      headline: post.title,
      datePublished: post.publishedAt,
      dateModified: post.updatedAt,
    });
  });
});

describe("buildPostMetadata", () => {
  it("概要が無ければ本文から説明を作り、canonical を記事の URL にする", () => {
    const metadata = buildPostMetadata({ post });
    expect(metadata.description).toContain("本文の書き出し。");
    expect(metadata.alternates?.canonical).toBe("/blog/20261230-abc123");
  });
});
