import type { blogComment } from "@/db/schema/blog";
import type { BlogComment } from "@/features/blog/model";

export function toBlogComment(row: typeof blogComment.$inferSelect): BlogComment {
  return {
    id: row.id,
    revision: row.revision,
    blockIndex: row.blockIndex,
    quote: row.quote,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
  };
}
