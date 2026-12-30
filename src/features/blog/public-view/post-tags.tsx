import Link from "next/link";
import { buildBlogHref } from "@/features/blog/public-view/list-blog-entries";

export function PostTags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <ul className="blog-tags" aria-label="タグ">
      {tags.map((tag) => (
        <li key={tag}>
          <Link href={buildBlogHref({ tag })} prefetch={false} className="blog-tag">
            #{tag}
          </Link>
        </li>
      ))}
    </ul>
  );
}
