import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPublicPost, listPublicPosts } from "@/features/blog/public-posts/public-posts";
import { BlogArticle } from "@/features/blog/public-view/blog-article";
import { buildPostJsonLd, buildPostMetadata } from "@/features/blog/public-view/post-metadata";
import { findRelatedPosts } from "@/features/blog/public-view/related-posts";
import { renderPost } from "@/features/blog/render-post/render-post";
import { blogSlugSchema } from "@/features/blog/schema";
import { PortfolioPage } from "@/features/portfolio/portfolio-page/portfolio-page";

type BlogPostPageProps = { params: Promise<{ slug: string }> };

async function findPost({ params }: BlogPostPageProps) {
  // 共通のヘッダーが要求ごとの描画を前提にしていて、ページの ISR は実行時に失敗する。
  // DB の結果だけを cache し、取り下げは BLOG_PUBLIC_CACHE_TAG の無効化で次の表示から効く
  const slug = blogSlugSchema.safeParse((await params).slug);
  const post = slug.success ? await getPublicPost({ slug: slug.data }) : null;
  return post ?? notFound();
}

export async function generateMetadata(props: BlogPostPageProps): Promise<Metadata> {
  return buildPostMetadata({ post: await findPost(props) });
}

export default async function BlogPostPage(props: BlogPostPageProps) {
  const post = await findPost(props);
  const [{ content, toc }, posts] = await Promise.all([
    renderPost({ kind: post.kind, body: post.body, postId: post.id }),
    listPublicPosts(),
  ]);
  return (
    <PortfolioPage>
      <script
        type="application/ld+json"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON を script に入れる手段が他に無く、`<` は逃がしてある
        dangerouslySetInnerHTML={{ __html: buildPostJsonLd({ post }) }}
      />
      <BlogArticle
        post={post}
        content={content}
        toc={toc}
        related={findRelatedPosts({ post, posts })}
      />
    </PortfolioPage>
  );
}
