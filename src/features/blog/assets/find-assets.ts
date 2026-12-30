import { desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { blogAsset } from "@/db/schema/blog";
import { buildAssetUrl, type UploadedAsset } from "@/features/blog/assets/asset-url";
import type { BlogImage, OwnerActor } from "@/features/blog/model";

const RECENT_ASSET_LIMIT = 50;

type AssetRow = Pick<
  typeof blogAsset.$inferSelect,
  "id" | "width" | "height" | "variants" | "fileName"
>;

const assetColumns = {
  id: blogAsset.id,
  width: blogAsset.width,
  height: blogAsset.height,
  variants: blogAsset.variants,
  fileName: blogAsset.fileName,
};

function toBlogImage({ id, width, height, variants }: AssetRow): BlogImage {
  return {
    id,
    width,
    height,
    widths: variants.map((variant) => variant.width).sort((a, b) => a - b),
  };
}

export function toUploadedAsset(row: AssetRow): UploadedAsset {
  return { ...toBlogImage(row), url: buildAssetUrl({ id: row.id }), fileName: row.fileName };
}

export async function getImages({ ids }: { ids: string[] }): Promise<Map<string, BlogImage>> {
  if (ids.length === 0) return new Map();
  const rows = await db.select(assetColumns).from(blogAsset).where(inArray(blogAsset.id, ids));
  return new Map(rows.map((row) => [row.id, toBlogImage(row)]));
}

export async function listRecentAssets({ owner }: { owner: OwnerActor }): Promise<UploadedAsset[]> {
  const rows = await db
    .select(assetColumns)
    .from(blogAsset)
    .where(eq(blogAsset.userId, owner.userId))
    .orderBy(desc(blogAsset.createdAt), desc(blogAsset.id))
    .limit(RECENT_ASSET_LIMIT);
  return rows.map(toUploadedAsset);
}
