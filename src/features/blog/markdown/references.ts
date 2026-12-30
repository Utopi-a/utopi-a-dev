import { buildTree } from "@/features/blog/markdown/build-tree";

/** 本文が参照する画像と商品の ID。公開してよい画像と商品をこの結果で決める。 */
export function extractReferences({ body }: { body: string }): {
  assetIds: string[];
  productIds: string[];
} {
  const { images, linkedImages, products } = buildTree({ kind: "article", body });
  return {
    assetIds: [...new Set([...images, ...linkedImages].map(({ id }) => id))],
    productIds: [...new Set(products.map(({ id }) => id))],
  };
}
