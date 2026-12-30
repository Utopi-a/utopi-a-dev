import type { PublicPostSummary } from "@/features/blog/model";

const MAX_RELATED = 3;

/** 同じタグが多い順。同数なら渡された順（新しい順）を保つ。 */
export function findRelatedPosts({
  post,
  posts,
}: {
  post: { id: string; tags: string[] };
  posts: PublicPostSummary[];
}) {
  return posts
    .filter((candidate) => candidate.id !== post.id)
    .map((candidate) => ({
      candidate,
      shared: candidate.tags.filter((tag) => post.tags.includes(tag)).length,
    }))
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, MAX_RELATED)
    .map(({ candidate }) => candidate);
}
