import type { BlogContent } from "@/features/blog/model";

/** サーバーは題名と概要の前後の空白を落として保存するので、その違いは変更とみなさない。 */
export function isSameContent({ a, b }: { a: BlogContent; b: BlogContent }) {
  return (
    a.title.trim() === b.title.trim() &&
    a.excerpt.trim() === b.excerpt.trim() &&
    a.body === b.body &&
    a.tags.length === b.tags.length &&
    a.tags.every((tag, index) => tag === b.tags[index])
  );
}
