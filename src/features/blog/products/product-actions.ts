"use server";

import { updateTag } from "next/cache";
import type { z } from "zod";
import type { BlogResult, OwnerActor } from "@/features/blog/model";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";
import { outcomeInputSchema, productInputSchema } from "@/features/blog/products/product-input";
import { saveProductOutcome } from "@/features/blog/products/product-outcomes";
import { archiveProduct, resumeProduct, saveProduct } from "@/features/blog/products/products";
import { BLOG_PUBLIC_CACHE_TAG } from "@/features/blog/public-posts/blog-public-cache-tag";
import { blogProductIdSchema } from "@/features/blog/schema";

async function writeAsOwner<Schema extends z.ZodType>({
  schema,
  input,
  write,
}: {
  schema: Schema;
  input: unknown;
  write: (options: { owner: OwnerActor; value: z.infer<Schema> }) => Promise<BlogResult<null>>;
}): Promise<BlogResult<null>> {
  const owner = await resolveBlogOwner();
  if (!owner.ok) return owner;
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const custom = parsed.error.issues.find(({ code }) => code === "custom");
    return { ok: false, code: "invalid", error: custom?.message ?? "入力内容を確認してください。" };
  }
  try {
    return await write({ owner: owner.value, value: parsed.data });
  } catch {
    // Drizzle の例外は SQL の引数を持つので、中身をログに出さない
    console.error("[blog] 商品の書き込みに失敗しました");
    return {
      ok: false,
      code: "unavailable",
      error: "保存できませんでした。もう一度お試しください。",
    };
  }
}

function refreshPublicPosts({ result }: { result: BlogResult<null> }) {
  if (result.ok) updateTag(BLOG_PUBLIC_CACHE_TAG);
  return result;
}

export async function createProductAction(input: unknown) {
  return refreshPublicPosts({
    result: await writeAsOwner({
      schema: productInputSchema,
      input,
      write: ({ owner, value }) => saveProduct({ owner, mode: "create", product: value }),
    }),
  });
}

export async function updateProductAction(input: unknown) {
  return refreshPublicPosts({
    result: await writeAsOwner({
      schema: productInputSchema,
      input,
      write: ({ owner, value }) => saveProduct({ owner, mode: "update", product: value }),
    }),
  });
}

export async function archiveProductAction(productId: unknown) {
  return refreshPublicPosts({
    result: await writeAsOwner({
      schema: blogProductIdSchema,
      input: productId,
      write: ({ owner, value }) => archiveProduct({ owner, productId: value }),
    }),
  });
}

export async function resumeProductAction(productId: unknown) {
  return refreshPublicPosts({
    result: await writeAsOwner({
      schema: blogProductIdSchema,
      input: productId,
      write: ({ owner, value }) => resumeProduct({ owner, productId: value }),
    }),
  });
}

export async function saveProductOutcomeAction(input: unknown) {
  return writeAsOwner({
    schema: outcomeInputSchema,
    input,
    write: ({ owner, value }) => saveProductOutcome({ owner, outcome: value }),
  });
}
