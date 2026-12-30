import type { Metadata } from "next";
import { after } from "next/server";
import { refreshStaleExternalPosts } from "@/features/blog/external-posts/external-posts";
import { BlogIndex } from "@/features/blog/public-view/blog-index";
import {
  buildBlogHref,
  listBlogEntries,
  parseBlogFilter,
} from "@/features/blog/public-view/list-blog-entries";
import { blogCover } from "@/features/blog/public-view/post-metadata";
import { PortfolioPage } from "@/features/portfolio/portfolio-page/portfolio-page";
import { feedAlternates, siteMetadataConfig } from "@/features/portfolio/site-metadata";

const share = {
  title: `${siteMetadataConfig.creator}のブログ`,
  description: "記事と短文、Zennとnoteの投稿をまとめています。",
  images: [blogCover],
};

type BlogPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ searchParams }: BlogPageProps): Promise<Metadata> {
  const filter = parseBlogFilter({ searchParams: await searchParams });
  return {
    title: "ブログ",
    description: share.description,
    alternates: { canonical: buildBlogHref(filter), types: feedAlternates },
    openGraph: {
      type: "website",
      locale: siteMetadataConfig.locale,
      url: buildBlogHref({}),
      siteName: siteMetadataConfig.applicationName,
      ...share,
    },
    twitter: {
      card: "summary_large_image",
      ...share,
    },
    ...(filter.query || filter.tag ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function BlogPage({ searchParams }: BlogPageProps) {
  // 検索条件を先に待つので、ビルド中はここで止まり、DB も外部の feed も読まない
  const filter = parseBlogFilter({ searchParams: await searchParams });
  after(async () => {
    try {
      await refreshStaleExternalPosts();
    } catch {
      console.error("[blog] failed to refresh external posts");
    }
  });
  return (
    <PortfolioPage>
      <BlogIndex filter={filter} result={await listBlogEntries(filter)} />
    </PortfolioPage>
  );
}
