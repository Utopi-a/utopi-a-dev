import { z } from "zod";
import { blogContentSchema } from "@/features/blog/schema";
import {
  listDeviceCopies,
  removeDeviceCopy,
  takeOverCopy,
  writeDeviceCopy,
} from "../device-copies";

/** 持ち主を区別せずに書いていた頃の key。誰のものか分からない。 */
const UNOWNED_KEY = "utopi-blog:quick-post";

export const quickDraftPrefix = ({ userId }: { userId: string }) => `${UNOWNED_KEY}:${userId}:`;

/** 公開を受け付ける長さと同じ基準。 */
export const shortBodySchema = blogContentSchema.shape.body;

const quickDraftSchema = z.object({
  id: z.uuid(),
  text: z.string(),
  photos: z.array(z.object({ assetId: z.uuid(), alt: z.string() })),
  // 受け付けない本文は届いているはずがなく、1 つでも添えると送信全体が拒まれ続ける
  unconfirmedBodies: z
    .array(z.string())
    .transform((bodies) => bodies.filter((body) => shortBodySchema.safeParse(body).success)),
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

/** この画面の書きかけが無ければ、ほかの画面が残した書きかけのうち新しいものを引き取る。 */
export function openQuickDraft({ userId, key }: { userId: string; key: string }): QuickDraft {
  const copies = listDeviceCopies({
    prefix: quickDraftPrefix({ userId }),
    schema: quickDraftSchema,
  });
  const copy = copies.find((candidate) => candidate.key === key) ?? copies.at(0);
  if (!copy) return newQuickDraft();
  if (copy.key !== key) takeOverCopy({ copy, key });
  return copy.value;
}

export function writeQuickDraft({ key, draft }: { key: string; draft: QuickDraft }): boolean {
  const isEmpty =
    draft.text === "" && draft.photos.length === 0 && draft.unconfirmedBodies.length === 0;
  if (!isEmpty) return writeDeviceCopy({ key, value: draft });
  removeDeviceCopy({ key });
  return true;
}

export function removeUnownedQuickDraft() {
  removeDeviceCopy({ key: UNOWNED_KEY });
}
