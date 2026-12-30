import { z } from "zod";
import { blogIdSchema, blogProductIdSchema } from "@/features/blog/schema";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

export const MAX_PRODUCT_LINKS = 10;
export const MAX_PROVIDER_LENGTH = 40;

const maxPostgresInteger = 2_147_483_647;

export const providerSchema = z.string().trim().min(1).max(MAX_PROVIDER_LENGTH);

const productLinkSchema = z.object({
  provider: providerSchema,
  url: z
    .url({ protocol: /^https$/ })
    .max(2000)
    .refine((value) => {
      const { username, password } = new URL(value);
      return username === "" && password === "";
    }, "ログイン情報を含む URL は登録できません。"),
  affiliate: z.boolean(),
});

export const productInputSchema = z.object({
  id: blogProductIdSchema,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500),
  assetId: blogIdSchema.nullable(),
  links: z
    .array(productLinkSchema)
    .max(MAX_PRODUCT_LINKS)
    .refine(
      (links) => new Set(links.map(({ provider }) => provider)).size === links.length,
      "同じ提供元のリンクが重複しています。",
    ),
});

export type ProductInput = z.infer<typeof productInputSchema>;

export const outcomeInputSchema = z.object({
  productId: blogProductIdSchema,
  provider: providerSchema,
  month: z
    .string()
    .regex(/^\d{4}-(?:0[1-9]|1[0-2])$/)
    .refine((month) => month <= getTokyoIsoDate().slice(0, 7), "先の月の成果は入力できません。"),
  orders: z.number().int().min(0).max(maxPostgresInteger),
  revenueYen: z.number().int().min(0).max(maxPostgresInteger),
});

export type OutcomeInput = z.infer<typeof outcomeInputSchema>;
