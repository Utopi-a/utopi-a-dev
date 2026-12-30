import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";
import { listPosts } from "@/features/blog/posts/posts";
import { CreateArticleButton } from "@/features/blog/studio/post-list/create-article-button";
import { PostList } from "@/features/blog/studio/post-list/post-list";
import { QuickPost } from "@/features/blog/studio/quick-post/quick-post";

export const metadata: Metadata = {
  title: "ブログ管理",
  robots: { index: false, follow: false },
};

const links = [
  { href: "/lab/blog/products", label: "商品" },
  { href: "/lab/blog/connections", label: "接続" },
  { href: "/blog", label: "公開ページ" },
] as const;

export default async function LabBlogManagePage({
  searchParams,
}: {
  searchParams: Promise<{ compose?: string }>;
}) {
  const owner = await resolveBlogOwner();
  const { compose } = await searchParams;
  if (!owner.ok) {
    if (owner.code === "unauthenticated") {
      const path = compose === "1" ? "/lab/blog/manage?compose=1" : "/lab/blog/manage";
      redirect(`/login?next=${encodeURIComponent(path)}`);
    }
    return <p className="py-8">{owner.error}</p>;
  }

  const posts = await listPosts({ actor: owner.value });

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 pt-6 pb-16 sm:pt-10">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <h1 className="site-title">ブログ管理</h1>
        <div className="flex gap-2">
          <CreateArticleButton />
          <QuickPost
            key={owner.value.userId}
            userId={owner.value.userId}
            isInitiallyOpen={compose === "1"}
          />
        </div>
      </div>
      <nav aria-label="ブログの管理" className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {links.map(({ href, label }) => (
          <Link key={href} href={href} className="py-1 text-primary underline underline-offset-4">
            {label}
          </Link>
        ))}
      </nav>
      <PostList posts={posts} />
    </div>
  );
}
