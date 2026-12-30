import { z } from "zod";

export const agentTokenHashSchema = z.string().regex(/^[0-9a-f]{64}$/);

/** 名前は URL で届くので、画面の見え方を変えられる制御文字と書字方向の文字を断る。 */
export const agentNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^\P{C}+$/u);

export const connectionRequestSchema = z.object({
  tokenHash: agentTokenHashSchema,
  name: agentNameSchema,
});

export type ConnectionRequest = z.infer<typeof connectionRequestSchema>;

/** 端末（scripts/blog/blog.mjs）が出す確認コードと同じ形にする。 */
export function buildConfirmationCode({ tokenHash }: { tokenHash: string }) {
  return `${tokenHash.slice(0, 4)}-${tokenHash.slice(4, 8)}`;
}
