import { and, arrayContains, eq, exists, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { blogAsset, blogPost, blogProduct, blogRevision } from "@/db/schema/blog";
import { decryptAsset } from "@/features/blog/assets/encrypt-asset";
import { describeError } from "@/features/blog/describe-error";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";
import { blogIdSchema } from "@/features/blog/schema";
import { resolveGalleryStorage } from "@/features/gallery/storage/resolve-gallery-storage";

// 取り下げた画像が CDN に残る時間の上限になるので、stale-while-revalidate を付けない
const PUBLIC_CACHE_CONTROL = "public, max-age=60, s-maxage=300";
// 同じ URL が見る人によって画像にも 404 にもなるので、一般公開の応答以外は共有キャッシュに入れない
const OWNER_CACHE_CONTROL = "private, no-store";

function respondEmpty({ status }: { status: 404 | 503 }) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

async function isPublished({ assetId }: { assetId: string }) {
  const publishedProduct = db
    .select({ id: blogProduct.id })
    .from(blogProduct)
    .where(
      and(
        eq(blogProduct.assetId, assetId),
        sql`${blogProduct.id} = any(${blogRevision.productIds})`,
      ),
    );
  const [post] = await db
    .select({ id: blogPost.id })
    .from(blogPost)
    .innerJoin(blogRevision, eq(blogPost.publishedRevisionId, blogRevision.id))
    .where(or(arrayContains(blogRevision.assetIds, [assetId]), exists(publishedProduct)))
    .limit(1);
  return post !== undefined;
}

async function resolveCacheControl({ assetId, userId }: { assetId: string; userId: string }) {
  if (await isPublished({ assetId })) return PUBLIC_CACHE_CONTROL;
  const owner = await resolveBlogOwner();
  return owner.ok && owner.value.userId === userId ? OWNER_CACHE_CONTROL : null;
}

/** 未公開の画像は、持ち主以外には存在しないものとして扱う。 */
export async function serveAsset({ id, width }: { id: string; width?: string }) {
  if (!blogIdSchema.safeParse(id).success) return respondEmpty({ status: 404 });
  try {
    const [asset] = await db.select().from(blogAsset).where(eq(blogAsset.id, id));
    if (!asset) return respondEmpty({ status: 404 });
    const variant = asset.variants.find(
      (candidate) => String(candidate.width) === (width ?? String(asset.width)),
    );
    if (!variant) return respondEmpty({ status: 404 });
    const cacheControl = await resolveCacheControl({ assetId: id, userId: asset.userId });
    if (!cacheControl) return respondEmpty({ status: 404 });

    const storageResult = resolveGalleryStorage();
    if (!storageResult.ok) throw new Error(storageResult.error);
    const encrypted = await storageResult.storage.get({ key: variant.key });
    if (!encrypted) throw new Error("保存先に画像のファイルがありません");
    const body = decryptAsset({
      encrypted,
      encryptionKey: asset.encryptionKey,
      objectKey: variant.key,
    });
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": "image/webp",
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": cacheControl,
      },
    });
  } catch (error) {
    console.error("画像を配信できませんでした", { id, reason: describeError({ error }) });
    return respondEmpty({ status: 503 });
  }
}
