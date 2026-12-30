"use server";

import { z } from "zod";
import { describeError } from "@/features/blog/describe-error";
import type { BlogContent, BlogPostKind, BlogResult } from "@/features/blog/model";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";
import { blogContentSchema, blogPostKindSchema } from "@/features/blog/schema";
import { type RenderedPreview, renderPreview } from "./render-preview";

const previewInputSchema = z.object({ kind: blogPostKindSchema, content: blogContentSchema });

export async function renderPreviewAction(input: {
  kind: BlogPostKind;
  content: BlogContent;
}): Promise<BlogResult<RenderedPreview>> {
  const owner = await resolveBlogOwner();
  if (!owner.ok) return owner;
  const parsed = previewInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, code: "invalid", error: "入力内容を確認してください" };
  }
  try {
    return { ok: true, value: await renderPreview({ userId: owner.value.userId, ...parsed.data }) };
  } catch (error) {
    console.error("プレビューを描画できませんでした", describeError({ error }));
    return { ok: false, code: "unavailable", error: "プレビューを更新できませんでした。" };
  }
}
