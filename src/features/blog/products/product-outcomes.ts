import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { blogProduct, blogProductOutcome } from "@/db/schema/blog";
import type { BlogResult, OwnerActor } from "@/features/blog/model";
import type { OutcomeInput } from "@/features/blog/products/product-input";

export async function saveProductOutcome({
  owner,
  outcome: { productId, provider, month, orders, revenueYen },
}: {
  owner: OwnerActor;
  outcome: OutcomeInput;
}): Promise<BlogResult<null>> {
  const [product] = await db
    .select({ id: blogProduct.id })
    .from(blogProduct)
    .where(and(eq(blogProduct.id, productId), eq(blogProduct.userId, owner.userId)));
  if (!product) return { ok: false, code: "not-found", error: "商品が見つかりません。" };

  await db
    .insert(blogProductOutcome)
    .values({ productId, provider, month, orders, revenueYen })
    .onConflictDoUpdate({
      target: [blogProductOutcome.productId, blogProductOutcome.provider, blogProductOutcome.month],
      set: { orders, revenueYen, updatedAt: sql`now()` },
    });
  return { ok: true, value: null };
}
