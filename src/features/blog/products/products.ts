import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { blogAsset, blogProduct } from "@/db/schema/blog";
import { getImages } from "@/features/blog/assets/assets";
import type { BlogImage, BlogProduct, BlogResult, OwnerActor } from "@/features/blog/model";
import type { ProductInput } from "@/features/blog/products/product-input";

async function toBlogProducts({
  rows,
}: {
  rows: (typeof blogProduct.$inferSelect)[];
}): Promise<BlogProduct[]> {
  const assetIds = [...new Set(rows.flatMap(({ assetId }) => assetId ?? []))];
  const images: ReadonlyMap<string, BlogImage> =
    assetIds.length > 0 ? await getImages({ ids: assetIds }) : new Map();
  return rows.map(({ id, name, description, assetId, links, archivedAt }) => ({
    id,
    name,
    description,
    image: (assetId && images.get(assetId)) || null,
    links,
    isArchived: archivedAt !== null,
  }));
}

export async function getProducts({ ids }: { ids: string[] }): Promise<Map<string, BlogProduct>> {
  if (ids.length === 0) return new Map();
  const rows = await db.select().from(blogProduct).where(inArray(blogProduct.id, ids));
  const products = await toBlogProducts({ rows });
  return new Map(products.map((product) => [product.id, product]));
}

/** 取り扱いを終えた商品も含む。 */
export async function listProducts({ userId }: { userId: string }): Promise<BlogProduct[]> {
  const rows = await db
    .select()
    .from(blogProduct)
    .where(eq(blogProduct.userId, userId))
    .orderBy(
      sql`${blogProduct.archivedAt} is not null`,
      asc(blogProduct.name),
      asc(blogProduct.id),
    );
  return toBlogProducts({ rows });
}

/** 商品の ID は本文に書かれるので、登録した後は変えられない。create は既存の商品を上書きしない。 */
export async function saveProduct({
  owner,
  mode,
  product: { id, name, description, assetId, links },
}: {
  owner: OwnerActor;
  mode: "create" | "update";
  product: ProductInput;
}): Promise<BlogResult<null>> {
  if (assetId !== null) {
    const [asset] = await db
      .select({ id: blogAsset.id })
      .from(blogAsset)
      .where(and(eq(blogAsset.id, assetId), eq(blogAsset.userId, owner.userId)));
    if (!asset) return { ok: false, code: "invalid", error: "画像が見つかりません。" };
  }

  if (mode === "create") {
    const created = await db
      .insert(blogProduct)
      .values({ id, userId: owner.userId, name, description, assetId, links })
      .onConflictDoNothing()
      .returning({ id: blogProduct.id });
    if (created.length === 0) {
      return { ok: false, code: "conflict", error: "この ID は使われています。" };
    }
    return { ok: true, value: null };
  }

  const updated = await db
    .update(blogProduct)
    .set({ name, description, assetId, links, updatedAt: sql`now()` })
    .where(and(eq(blogProduct.id, id), eq(blogProduct.userId, owner.userId)))
    .returning({ id: blogProduct.id });
  return updated.length > 0 ? { ok: true, value: null } : productNotFound();
}

export async function archiveProduct({
  owner,
  productId,
}: {
  owner: OwnerActor;
  productId: string;
}): Promise<BlogResult<null>> {
  const updated = await db
    .update(blogProduct)
    .set({
      archivedAt: sql`coalesce(${blogProduct.archivedAt}, now())`,
      updatedAt: sql`now()`,
    })
    .where(and(eq(blogProduct.id, productId), eq(blogProduct.userId, owner.userId)))
    .returning({ id: blogProduct.id });
  return updated.length > 0 ? { ok: true, value: null } : productNotFound();
}

export async function resumeProduct({
  owner,
  productId,
}: {
  owner: OwnerActor;
  productId: string;
}): Promise<BlogResult<null>> {
  const updated = await db
    .update(blogProduct)
    .set({ archivedAt: null, updatedAt: sql`now()` })
    .where(and(eq(blogProduct.id, productId), eq(blogProduct.userId, owner.userId)))
    .returning({ id: blogProduct.id });
  return updated.length > 0 ? { ok: true, value: null } : productNotFound();
}

function productNotFound(): BlogResult<null> {
  return { ok: false, code: "not-found", error: "商品が見つかりません。" };
}

export function isAffiliateEnabled() {
  const setting = process.env.BLOG_AFFILIATE_ENABLED;
  return setting === undefined ? process.env.VERCEL_ENV === "production" : setting === "true";
}
