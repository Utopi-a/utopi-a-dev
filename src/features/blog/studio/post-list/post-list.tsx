"use client";

import { NotebookPenIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { BlogPostSummary } from "@/features/blog/model";
import { cn } from "@/lib/cn";
import { ExpandShortDialog } from "../expand-short/expand-short-dialog";
import { formatTokyoDateTime } from "../format-tokyo-date-time";

const FILTERS: ReadonlyArray<{
  id: string;
  label: string;
  matches: (post: BlogPostSummary) => boolean;
}> = [
  { id: "all", label: "すべて", matches: () => true },
  { id: "article", label: "記事", matches: (post) => post.kind === "article" },
  { id: "short", label: "短文", matches: (post) => post.kind === "short" },
  { id: "draft", label: "下書き", matches: (post) => !post.isPublished },
  { id: "published", label: "公開中", matches: (post) => post.isPublished },
  { id: "changed", label: "未公開の変更", matches: (post) => post.hasUnpublishedChanges },
  { id: "comments", label: "未解決のメモ", matches: (post) => post.openCommentCount > 0 },
  { id: "proposals", label: "改稿案", matches: (post) => post.pendingProposalCount > 0 },
];

function emptyLabel({ post }: { post: BlogPostSummary }) {
  if (post.kind === "article") return "題名のない記事";
  // 空の短文は公開できないので、公開したことがあれば写真だけの短文
  return post.publishedAt ? "写真だけの短文" : "本文のない短文";
}

function PostRow({ post, onExpand }: { post: BlogPostSummary; onExpand: () => void }) {
  const heading = post.title.trim() || post.lead.trim();
  const canExpand = post.kind === "short" && post.isPublished;
  return (
    <li className="border-b sm:flex sm:items-center sm:gap-x-6">
      <Link
        href={`/lab/blog/manage/${post.id}`}
        className={cn(
          "group block min-w-0 flex-1 rounded-sm py-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          canExpand && "max-sm:pb-1",
        )}
      >
        <span
          className={cn(
            "line-clamp-2 leading-relaxed [overflow-wrap:anywhere] group-hover:text-primary",
            post.kind === "article" && "font-semibold",
            !heading && "text-muted-foreground",
          )}
        >
          {heading || emptyLabel({ post })}
        </span>
        <span className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-muted-foreground">
          <span>{post.kind === "article" ? "記事" : "短文"}</span>
          <span className={cn(post.isPublished && "text-foreground")}>
            {post.isPublished ? "公開中" : "下書き"}
          </span>
          <time dateTime={post.updatedAt} className="tabular-nums">
            {formatTokyoDateTime({ iso: post.updatedAt })}
          </time>
          {post.hasUnpublishedChanges ? <span className="text-primary">未公開の変更</span> : null}
          {post.openCommentCount > 0 ? (
            <span className="text-primary">メモ {post.openCommentCount} 件</span>
          ) : null}
          {post.pendingProposalCount > 0 ? (
            <span className="text-primary">改稿案 {post.pendingProposalCount} 件</span>
          ) : null}
        </span>
      </Link>
      {canExpand ? (
        <Button
          variant="ghost"
          className="h-11 px-2.5 text-muted-foreground max-sm:mb-1 max-sm:-ml-2.5 sm:-mr-2.5"
          onClick={onExpand}
        >
          <NotebookPenIcon aria-hidden />
          記事に広げる
        </Button>
      ) : null}
    </li>
  );
}

export function PostList({ posts }: { posts: BlogPostSummary[] }) {
  const [filterId, setFilterId] = useState("all");
  const [expandingId, setExpandingId] = useState<string | null>(null);
  const counted = FILTERS.map((filter) => ({ ...filter, posts: posts.filter(filter.matches) }));
  // 絞り込み中に最後の 1 件が片付くと、選んでいた条件が消える
  const selected =
    counted.find((filter) => filter.id === filterId && filter.posts.length > 0) ?? counted[0];

  if (posts.length === 0) return <p>まだ何も書いていません。短文から始められます。</p>;
  return (
    <>
      <fieldset className="flex flex-wrap gap-x-5">
        <legend className="sr-only">絞り込み</legend>
        {counted
          .filter((filter) => filter.posts.length > 0)
          .map((filter) => (
            <button
              key={filter.id}
              type="button"
              aria-pressed={filter.id === selected?.id}
              onClick={() => setFilterId(filter.id)}
              className={cn(
                "h-11 min-w-11 border-b-2 border-transparent text-left text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
                filter.id === selected?.id && "border-primary text-foreground",
              )}
            >
              {filter.label}
              <span className="ml-1.5 tabular-nums">{filter.posts.length}</span>
            </button>
          ))}
      </fieldset>
      <ul className="mt-2 border-t">
        {selected?.posts.map((post) => (
          <PostRow key={post.id} post={post} onExpand={() => setExpandingId(post.id)} />
        ))}
      </ul>
      {expandingId ? (
        <ExpandShortDialog postId={expandingId} onClose={() => setExpandingId(null)} />
      ) : null}
    </>
  );
}
