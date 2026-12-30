import { notFound } from "next/navigation";
import { getPublicPost } from "@/features/blog/public-posts/public-posts";
import { postImageSize, renderPostImage } from "@/features/blog/public-view/post-image";
import { getPostTitle } from "@/features/blog/public-view/post-text";
import { blogSlugSchema } from "@/features/blog/schema";
import { siteMetadataConfig } from "@/features/portfolio/site-metadata";

export const size = postImageSize;
export const contentType = "image/png";

export default async function PostImage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = blogSlugSchema.safeParse((await params).slug);
  const post = slug.success ? await getPublicPost({ slug: slug.data }) : null;
  if (!post) notFound();
  try {
    return new Response(await renderPostImage({ title: getPostTitle({ post }) }), {
      headers: { "Content-Type": contentType, "Cache-Control": "public, max-age=0, s-maxage=300" },
    });
  } catch {
    console.error("[blog] failed to render a post image");
    return new Response(null, {
      status: 307,
      headers: { Location: siteMetadataConfig.openGraphImage.path, "Cache-Control": "no-store" },
    });
  }
}
