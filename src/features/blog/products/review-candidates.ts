import type { BlogProduct } from "@/features/blog/model";

const staleAfterDays = 180;
const dayMs = 86_400_000;

export type PublishedPostWithProducts = {
  id: string;
  label: string;
  lastPublishedAt: Date;
  productIds: string[];
};

export type ReviewCandidate = { postId: string; label: string; reasons: string[] };

export function findReviewCandidates({
  posts,
  products,
  now,
}: {
  posts: PublishedPostWithProducts[];
  products: BlogProduct[];
  now: Date;
}): ReviewCandidate[] {
  const productsById = new Map(products.map((product) => [product.id, product]));
  return posts.flatMap(({ id, label, lastPublishedAt, productIds }) => {
    const used = productIds.flatMap((productId) => productsById.get(productId) ?? []);
    if (used.length === 0) return [];
    const reasons = [
      ...used
        .filter(({ isArchived }) => isArchived)
        .map(({ name }) => `「${name}」は取り扱いを終えています`),
      ...used
        .filter(({ isArchived, links }) => !isArchived && links.length === 0)
        .map(({ name }) => `「${name}」にリンクがありません`),
    ];
    const elapsedDays = Math.floor((now.getTime() - lastPublishedAt.getTime()) / dayMs);
    if (now.getTime() - lastPublishedAt.getTime() > staleAfterDays * dayMs) {
      reasons.push(`最後の公開から ${elapsedDays} 日たっています`);
    }
    return reasons.length > 0 ? [{ postId: id, label, reasons }] : [];
  });
}
