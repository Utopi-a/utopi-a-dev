import { ArrowUpRight, Search, X } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ExternalPost, PublicPostSummary } from "@/features/blog/model";
import {
  type BlogFilter,
  buildBlogHref,
  type listBlogEntries,
} from "@/features/blog/public-view/list-blog-entries";
import { PostTags } from "@/features/blog/public-view/post-tags";
import { formatBlogDate } from "@/features/blog/public-view/post-text";
import { ShortBody } from "@/features/blog/public-view/short-body";
import "./blog.css";

const sourceNames = { zenn: "Zenn", note: "note" } satisfies Record<ExternalPost["source"], string>;

function OwnEntry({ post }: { post: PublicPostSummary }) {
  const href = `/blog/${post.slug}`;
  const date = (
    <time dateTime={post.publishedAt}>{formatBlogDate({ date: post.publishedAt })}</time>
  );
  return (
    <article className="blog-entry">
      <p className="blog-meta">
        {post.title ? (
          date
        ) : (
          <Link href={href} prefetch={false} className="blog-date-link">
            {date}
          </Link>
        )}
      </p>
      {post.title ? (
        <h2 className="pf-entry-title">
          <Link href={href} prefetch={false} className="blog-title-link">
            {post.title}
          </Link>
        </h2>
      ) : null}
      {post.shortBody === null ? null : <ShortBody postId={post.id} body={post.shortBody} />}
      {post.kind === "article" && post.excerpt ? (
        <p className="pf-entry-description">{post.excerpt}</p>
      ) : null}
      <PostTags tags={post.tags} />
    </article>
  );
}

function ExternalEntry({ post }: { post: ExternalPost }) {
  return (
    <article className="blog-entry">
      <p className="blog-meta">
        <time dateTime={post.publishedAt}>{formatBlogDate({ date: post.publishedAt })}</time>
        <span>{sourceNames[post.source]}</span>
      </p>
      <h2 className="pf-entry-title">
        <a href={post.url} target="_blank" rel="noopener noreferrer" className="blog-title-link">
          {post.title}
          <ArrowUpRight aria-hidden="true" className="blog-external-icon" />
          <span className="sr-only">（{sourceNames[post.source]}を新しいタブで開く）</span>
        </a>
      </h2>
    </article>
  );
}

type BlogIndexProps = {
  filter: BlogFilter;
  result: Awaited<ReturnType<typeof listBlogEntries>>;
};

export function BlogIndex({ filter, result }: BlogIndexProps) {
  const { query, tag } = filter;
  const { entries, page, pageCount, ownPostsFailed } = result;
  return (
    <>
      <header className="pf-page-head">
        <h1 className="site-title">ブログ</h1>
        <search>
          <form action="/blog" className="blog-search">
            <Input
              type="search"
              name="q"
              defaultValue={query}
              maxLength={100}
              aria-label="記事を検索"
              className="h-11"
            />
            {tag ? <input type="hidden" name="tag" value={tag} /> : null}
            <Button type="submit" variant="outline" className="h-11">
              <Search aria-hidden="true" />
              検索
            </Button>
          </form>
        </search>
        {query || tag ? (
          <div className="blog-filters">
            {query ? (
              <Link href={buildBlogHref({ tag })} className="blog-filter">
                「{query}」
                <X aria-hidden="true" />
                <span className="sr-only">の検索をやめる</span>
              </Link>
            ) : null}
            {tag ? (
              <Link href={buildBlogHref({ query })} className="blog-filter">
                #{tag}
                <X aria-hidden="true" />
                <span className="sr-only">の絞り込みをやめる</span>
              </Link>
            ) : null}
          </div>
        ) : null}
      </header>
      <div className="blog-results">
        {ownPostsFailed ? (
          <p role="status" className="blog-notice">
            このサイトの記事を読み込めませんでした。時間をおいて開き直してください。
          </p>
        ) : null}
        {entries.length > 0 ? (
          <ul className="pf-list">
            {entries.map((entry) => (
              <li key={entry.type === "own" ? entry.post.id : entry.post.url}>
                {entry.type === "own" ? (
                  <OwnEntry post={entry.post} />
                ) : (
                  <ExternalEntry post={entry.post} />
                )}
              </li>
            ))}
          </ul>
        ) : ownPostsFailed ? null : (
          <p className="site-lead">
            {query || tag ? "条件に合う記事はありません" : "まだ公開記事はありません"}
          </p>
        )}
        {pageCount > 1 ? (
          <nav aria-label="ページ" className="blog-pages">
            {page > 1 ? (
              <Link
                href={buildBlogHref({ query, tag, page: page - 1 })}
                prefetch={false}
                rel="prev"
              >
                新しい記事
              </Link>
            ) : (
              <span />
            )}
            <span aria-current="page">
              {page} / {pageCount}
            </span>
            {page < pageCount ? (
              <Link
                href={buildBlogHref({ query, tag, page: page + 1 })}
                prefetch={false}
                rel="next"
              >
                古い記事
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </div>
    </>
  );
}
