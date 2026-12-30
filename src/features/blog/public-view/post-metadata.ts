import type { Metadata } from "next";
import type { PublicPost } from "@/features/blog/model";
import { getPostDescription, getPostTitle } from "@/features/blog/public-view/post-text";
import { feedAlternates, siteMetadataConfig } from "@/features/portfolio/site-metadata";

export const blogCover = {
  url: "/blog-cover.png",
  width: 1200,
  height: 630,
  alt: `ブログ | ${siteMetadataConfig.applicationName}`,
  type: "image/png",
};

/** 開いた URL の追跡用パラメーターを含まない、記事の正規の URL。 */
export function buildPostUrl({ post }: { post: Pick<PublicPost, "slug"> }) {
  return `${siteMetadataConfig.siteUrl}/blog/${post.slug}`;
}

export function buildPostMetadata({ post }: { post: PublicPost }): Metadata {
  const title = getPostTitle({ post });
  const description = getPostDescription({ post });
  const url = `/blog/${post.slug}`;
  return {
    title,
    description,
    alternates: { canonical: url, types: feedAlternates },
    openGraph: {
      type: "article",
      locale: siteMetadataConfig.locale,
      siteName: siteMetadataConfig.applicationName,
      url,
      title,
      description,
      publishedTime: post.publishedAt,
      modifiedTime: post.updatedAt,
      tags: post.tags,
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** script 要素に入れる JSON。本文由来の文字が要素を閉じないよう `<` を逃がす。 */
export function buildPostJsonLd({ post }: { post: PublicPost }) {
  const url = buildPostUrl({ post });
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: getPostTitle({ post }),
    description: getPostDescription({ post }),
    datePublished: post.publishedAt,
    dateModified: post.updatedAt,
    inLanguage: siteMetadataConfig.lang,
    keywords: post.tags,
    mainEntityOfPage: url,
    url,
    author: {
      "@type": "Person",
      name: siteMetadataConfig.creator,
      url: siteMetadataConfig.siteUrl,
    },
  }).replaceAll("<", "\\u003c");
}
