import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { blogAsset, blogProduct } from "@/db/schema/blog";
import { type CheckIssue, checkPost } from "@/features/blog/markdown/check-post";
import { extractReferences } from "@/features/blog/markdown/references";
import type { BlogContent, BlogPostKind } from "@/features/blog/model";

/**
 * 公開前の点検。画面と CLI で通った原稿が公開で断られないよう、公開処理もこの結果で決める。
 * 画像と商品は、持ち主が登録したものだけを登録済みとして扱う。
 */
export async function findPostIssues({
  userId,
  kind,
  content,
  database = db,
}: {
  userId: string;
  kind: BlogPostKind;
  content: BlogContent;
  database?: Pick<typeof db, "select">;
}): Promise<CheckIssue[]> {
  const { assetIds, productIds } = extractReferences({ body: content.body });
  const assets = await database
    .select({ id: blogAsset.id })
    .from(blogAsset)
    .where(and(eq(blogAsset.userId, userId), inArray(blogAsset.id, assetIds)));
  const products = await database
    .select({ id: blogProduct.id })
    .from(blogProduct)
    .where(and(eq(blogProduct.userId, userId), inArray(blogProduct.id, productIds)));
  return checkPost({
    kind,
    content,
    knownAssetIds: new Set(assets.map(({ id }) => id)),
    knownProductIds: new Set(products.map(({ id }) => id)),
  });
}
