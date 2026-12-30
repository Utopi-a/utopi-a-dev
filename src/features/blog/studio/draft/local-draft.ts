import { z } from "zod";
import type { BlogContent } from "@/features/blog/model";
import type { DeviceCopy } from "../device-copies";

export const localDraftSchema = z.object({
  baseRevision: z.number(),
  content: z.object({
    title: z.string(),
    excerpt: z.string(),
    body: z.string(),
    tags: z.array(z.string()),
  }),
});

export type LocalDraft = { baseRevision: number; content: BlogContent };
export type LocalDraftCopy = DeviceCopy<LocalDraft>;

export const localDraftPrefix = ({ postId }: { postId: string }) => `utopi-blog:draft:${postId}:`;
