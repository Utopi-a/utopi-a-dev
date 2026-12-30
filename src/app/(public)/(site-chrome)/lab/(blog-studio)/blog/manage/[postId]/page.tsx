import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";
import { listOwnerTags } from "@/features/blog/posts/list-owner-tags";
import { getPost } from "@/features/blog/posts/posts";
import { listProducts } from "@/features/blog/products/products";
import { blogIdSchema } from "@/features/blog/schema";
import { PostStudio } from "@/features/blog/studio/post-studio";
import { renderPreview } from "@/features/blog/studio/preview/render-preview";

export const metadata: Metadata = {
  title: "原稿の確認",
  robots: { index: false, follow: false },
};

export default async function LabBlogPostPage({
  params,
  searchParams,
}: {
  params: Promise<{ postId: string }>;
  searchParams: Promise<{ view?: string; request?: string }>;
}) {
  const owner = await resolveBlogOwner();
  const { postId } = await params;
  if (!owner.ok) {
    if (owner.code === "unauthenticated") {
      redirect(`/login?next=${encodeURIComponent(`/lab/blog/manage/${postId}`)}`);
    }
    return <p className="py-8">{owner.error}</p>;
  }
  if (!blogIdSchema.safeParse(postId).success) notFound();

  const [post, products, tagSuggestions, { view, request }] = await Promise.all([
    getPost({ actor: owner.value, postId }),
    listProducts({ userId: owner.value.userId }),
    listOwnerTags({ actor: owner.value }),
    searchParams,
  ]);
  if (!post.ok) {
    if (post.code === "not-found") notFound();
    return <p className="py-8">{post.error}</p>;
  }
  const preview = await renderPreview({
    userId: owner.value.userId,
    kind: post.value.kind,
    content: post.value,
  });

  return (
    <PostStudio
      key={postId}
      initialPost={post.value}
      initialPreview={preview}
      products={products}
      tagSuggestions={tagSuggestions}
      initialView={view === "edit" ? "edit" : "preview"}
      opensRequest={request === "1"}
    />
  );
}
