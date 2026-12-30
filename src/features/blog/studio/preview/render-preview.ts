import type { ReactNode } from "react";
import type { CheckIssue } from "@/features/blog/markdown/check-post";
import type { TocItem } from "@/features/blog/markdown/render-markdown";
import type { BlogContent, BlogPostKind } from "@/features/blog/model";
import { findPostIssues } from "@/features/blog/posts/find-post-issues";
import { renderPost } from "@/features/blog/render-post/render-post";

export type RenderedPreview = { content: ReactNode; toc: TocItem[]; issues: CheckIssue[] };

export async function renderPreview({
  userId,
  kind,
  content,
}: {
  userId: string;
  kind: BlogPostKind;
  content: BlogContent;
}): Promise<RenderedPreview> {
  const [rendered, issues] = await Promise.all([
    renderPost({ kind, body: content.body, postId: null }),
    findPostIssues({ userId, kind, content }),
  ]);
  return { ...rendered, issues };
}
