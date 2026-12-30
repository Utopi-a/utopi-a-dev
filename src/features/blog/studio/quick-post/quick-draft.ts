import { z } from "zod";

const STORAGE_KEY = "utopi-blog:quick-post";

const quickDraftSchema = z.object({
  id: z.uuid(),
  text: z.string(),
  photos: z.array(z.object({ assetId: z.uuid(), alt: z.string() })),
  unconfirmedBodies: z.array(z.string()),
  isSeparatePost: z.boolean(),
});

export type QuickPhoto = { assetId: string; alt: string };

export type QuickDraft = {
  /** 送信に失敗したときの再送を 1 件にまとめるため、書き始めから投稿できるまで変えない */
  id: string;
  text: string;
  /** サーバーに保存できた写真だけ */
  photos: QuickPhoto[];
  /** この id で送り、結果を確かめられていない本文。どれが届いたか分からないので全部残す。写真の記法も含む */
  unconfirmedBodies: string[];
  /** 前に送った短文が別の画面で変更されていたので、別の短文として投稿する */
  isSeparatePost: boolean;
};

export function newQuickDraft({
  text = "",
  photos = [],
  isSeparatePost = false,
}: Partial<Pick<QuickDraft, "text" | "photos" | "isSeparatePost">> = {}): QuickDraft {
  return { id: crypto.randomUUID(), text, photos, unconfirmedBodies: [], isSeparatePost };
}

export function readQuickDraft(): QuickDraft {
  try {
    const parsed = quickDraftSchema.safeParse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? ""));
    if (parsed.success) return parsed.data;
  } catch {
    // 保存した書きかけが無い、または読めない
  }
  return newQuickDraft();
}

export function writeQuickDraft({ draft }: { draft: QuickDraft }): boolean {
  const isEmpty =
    draft.text === "" && draft.photos.length === 0 && draft.unconfirmedBodies.length === 0;
  try {
    if (isEmpty) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}
