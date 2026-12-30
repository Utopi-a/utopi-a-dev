import type { ReactNode } from "react";
import type { TocItem } from "@/features/blog/markdown/render-markdown";
import type { PublicPost, PublicPostSummary } from "@/features/blog/model";
import { buildMarkdownLink } from "@/features/blog/public-view/build-markdown-link";
import { buildPostUrl } from "@/features/blog/public-view/post-metadata";
import { PostTags } from "@/features/blog/public-view/post-tags";
import { formatBlogDate, getPostTitle } from "@/features/blog/public-view/post-text";
import { SharePost } from "@/features/blog/public-view/share-post";
import { EntryRow } from "@/features/portfolio/entry-row/entry-row";
import { PageHeader } from "@/features/portfolio/page-header/page-header";
import "./blog.css";

function TocLinks({ toc }: { toc: TocItem[] }) {
  return (
    <ol className="blog-toc-list">
      {toc.map(({ id, text, depth }) => (
        <li key={id} data-depth={depth}>
          <a href={`#${encodeURIComponent(id)}`}>{text}</a>
        </li>
      ))}
    </ol>
  );
}

type BlogArticleProps = {
  post: PublicPost;
  content: ReactNode;
  toc: TocItem[];
  related: PublicPostSummary[];
};

export function BlogArticle({ post, content, toc, related }: BlogArticleProps) {
  const publishedDate = formatBlogDate({ date: post.publishedAt });
  const updatedDate = formatBlogDate({ date: post.updatedAt });
  const isUpdated =
    Date.parse(post.updatedAt) > Date.parse(post.publishedAt) && updatedDate !== publishedDate;
  const title = getPostTitle({ post });
  const url = buildPostUrl({ post });
  return (
    <>
      <article className="blog-article">
        <div className="blog-article-head">
          <PageHeader
            title={post.title || publishedDate}
            parent={{ href: "/blog", label: "← ブログ" }}
          />
          {post.title || isUpdated ? (
            <p className="blog-meta">
              {post.title ? <time dateTime={post.publishedAt}>{publishedDate}</time> : null}
              {isUpdated ? (
                <span>
                  更新 <time dateTime={post.updatedAt}>{updatedDate}</time>
                </span>
              ) : null}
            </p>
          ) : null}
          <PostTags tags={post.tags} />
        </div>
        {toc.length > 1 ? (
          <>
            <nav aria-label="目次" className="blog-toc-side">
              <p className="blog-toc-title">目次</p>
              <TocLinks toc={toc} />
            </nav>
            <details className="blog-toc-inline">
              <summary>目次</summary>
              <nav aria-label="目次">
                <TocLinks toc={toc} />
              </nav>
            </details>
          </>
        ) : null}
        <div className="blog-prose blog-article-body">{content}</div>
        <SharePost title={title} url={url} markdownLink={buildMarkdownLink({ title, url })} />
      </article>
      {related.length > 0 ? (
        <section className="blog-related">
          <h2 className="site-heading">関連記事</h2>
          <ul className="pf-list">
            {related.map((item) => (
              <li key={item.id}>
                <EntryRow
                  title={getPostTitle({ post: { ...item, body: item.shortBody ?? "" } })}
                  meta={formatBlogDate({ date: item.publishedAt })}
                  href={`/blog/${item.slug}`}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
