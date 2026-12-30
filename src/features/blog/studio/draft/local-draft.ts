import { z } from "zod";
import type { BlogContent } from "@/features/blog/model";

const localDraftSchema = z.object({
  baseRevision: z.number(),
  content: z.object({
    title: z.string(),
    excerpt: z.string(),
    body: z.string(),
    tags: z.array(z.string()),
  }),
});

export type LocalDraft = { baseRevision: number; content: BlogContent };

const keyFor = ({ postId }: { postId: string }) => `utopi-blog:draft:${postId}`;

export function readLocalDraft({ postId }: { postId: string }): LocalDraft | null {
  try {
    const raw = localStorage.getItem(keyFor({ postId }));
    if (!raw) return null;
    const parsed = localDraftSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** 容量不足やプライベートブラウズで書けないときは false。 */
export function writeLocalDraft({ postId, draft }: { postId: string; draft: LocalDraft }): boolean {
  try {
    localStorage.setItem(keyFor({ postId }), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearLocalDraft({ postId }: { postId: string }) {
  try {
    localStorage.removeItem(keyFor({ postId }));
  } catch {
    // 保存領域が使えない端末では、消すものも無い
  }
}
