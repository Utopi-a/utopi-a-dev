"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { getPublishedContentAction } from "@/features/blog/actions";
import type { CheckIssue } from "@/features/blog/markdown/check-post";
import type { BlogContent, BlogPostDetail, BlogResult } from "@/features/blog/model";
import { callAction } from "../call-action";
import { diffContent } from "../content-diff/content-diff";
import { ContentDiffView } from "../content-diff/content-diff-view";
import { renderPreviewAction } from "../preview/render-preview-action";
import { StudioDialog } from "../studio-dialog";

type Review = { issues: CheckIssue[]; published: BlogContent | null };

const LEVELS = [
  { level: "error", label: "公開する前に直すこと", className: "text-destructive" },
  { level: "warning", label: "確かめること", className: "text-foreground" },
] as const;

function IssueList({ issues }: { issues: CheckIssue[] }) {
  return LEVELS.map(({ level, label, className }) => {
    const matched = issues.filter((issue) => issue.level === level);
    if (matched.length === 0) return null;
    return (
      <section key={level}>
        <h3 className={`text-sm font-semibold ${className}`}>{label}</h3>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
          {matched.map((issue) => (
            <li key={`${issue.code}:${issue.line}:${issue.message}`}>
              {issue.line ? `${issue.line} 行目: ` : null}
              {issue.message}
            </li>
          ))}
        </ul>
      </section>
    );
  });
}

export function PublishDialog({
  post,
  content,
  openCommentCount,
  onClose,
  onPublish,
}: {
  post: Pick<BlogPostDetail, "id" | "kind" | "slug" | "isPublished">;
  content: BlogContent;
  openCommentCount: number;
  onClose: () => void;
  onPublish: () => Promise<BlogResult<unknown>>;
}) {
  const [review, setReview] = useState<BlogResult<Review> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const { id: postId, kind, isPublished } = post;

  useEffect(() => {
    let isCurrent = true;
    const load = async (): Promise<BlogResult<Review>> => {
      const preview = await callAction({ run: () => renderPreviewAction({ kind, content }) });
      if (!preview.ok) return preview;
      if (!isPublished) {
        return { ok: true, value: { issues: preview.value.issues, published: null } };
      }
      const published = await callAction({ run: () => getPublishedContentAction({ postId }) });
      if (!published.ok) return published;
      return { ok: true, value: { issues: preview.value.issues, published: published.value } };
    };
    void load().then((result) => {
      if (isCurrent) setReview(result);
    });
    return () => {
      isCurrent = false;
    };
  }, [postId, kind, isPublished, content]);

  const canPublish = review?.ok && !review.value.issues.some((issue) => issue.level === "error");
  const label = isPublished ? "更新を公開" : "公開する";

  return (
    <StudioDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={isPublished ? "更新を公開しますか" : "公開しますか"}
      className="sm:max-w-3xl"
      footer={
        <>
          {error ? (
            <p role="alert" className="mr-auto text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button variant="outline" size="lg" onClick={onClose}>
            戻る
          </Button>
          <Button
            size="lg"
            disabled={!canPublish || isPublishing}
            onClick={async () => {
              setIsPublishing(true);
              setError(null);
              const result = await onPublish();
              setIsPublishing(false);
              if (!result.ok) setError(result.error);
            }}
          >
            {label}
          </Button>
        </>
      }
    >
      {review === null ? <p className="text-muted-foreground">確かめています…</p> : null}
      {review && !review.ok ? (
        <p role="alert" className="text-destructive">
          {review.error}
        </p>
      ) : null}
      {review?.ok ? (
        <div className="space-y-6">
          <IssueList issues={review.value.issues} />
          {openCommentCount > 0 ? (
            <p className="text-sm">未解決のメモが {openCommentCount} 件あります。</p>
          ) : null}
          {review.value.published ? (
            <ContentDiffView
              diff={diffContent({ before: review.value.published, after: content })}
              sameText="公開中の版と同じ内容です。"
            />
          ) : (
            <dl className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-4 gap-y-2 [overflow-wrap:anywhere]">
              {kind === "article" ? (
                <>
                  <dt className="text-muted-foreground">題名</dt>
                  <dd className="font-semibold">{content.title || "なし"}</dd>
                  <dt className="text-muted-foreground">概要</dt>
                  <dd>{content.excerpt || "なし"}</dd>
                </>
              ) : (
                <>
                  <dt className="text-muted-foreground">本文</dt>
                  <dd className="line-clamp-6 whitespace-pre-wrap">{content.body}</dd>
                </>
              )}
              <dt className="text-muted-foreground">タグ</dt>
              <dd>{content.tags.join("、") || "なし"}</dd>
              <dt className="text-muted-foreground">URL</dt>
              <dd>/blog/{post.slug}</dd>
            </dl>
          )}
        </div>
      ) : null}
    </StudioDialog>
  );
}
