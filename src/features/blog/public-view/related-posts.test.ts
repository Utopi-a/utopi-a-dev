import { describe, expect, it } from "vitest";
import type { PublicPostSummary } from "@/features/blog/model";
import { findRelatedPosts } from "./related-posts";

function summary({ id, tags }: { id: string; tags: string[] }): PublicPostSummary {
  return {
    id,
    kind: "article",
    slug: id,
    title: id,
    excerpt: "",
    tags,
    shortBody: null,
    publishedAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
  };
}

describe("findRelatedPosts", () => {
  it("同じタグが多い順に 3 件まで選び、自分とタグの重ならない記事を除く", () => {
    const posts = [
      summary({ id: "self", tags: ["a", "b"] }),
      summary({ id: "one-new", tags: ["a"] }),
      summary({ id: "none", tags: ["z"] }),
      summary({ id: "two", tags: ["b", "a"] }),
      summary({ id: "one-old", tags: ["b"] }),
      summary({ id: "one-oldest", tags: ["b"] }),
    ];
    expect(findRelatedPosts({ post: posts[0], posts }).map(({ id }) => id)).toEqual([
      "two",
      "one-new",
      "one-old",
    ]);
  });
});
