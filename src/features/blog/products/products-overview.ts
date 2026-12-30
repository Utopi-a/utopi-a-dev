import { and, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  type BlogProductLink,
  blogPost,
  blogProduct,
  blogProductClick,
  blogProductOutcome,
  blogRevision,
} from "@/db/schema/blog";
import { buildAssetUrl } from "@/features/blog/assets/asset-url";
import type { BlogProduct, OwnerActor } from "@/features/blog/model";
import { listProducts } from "@/features/blog/products/products";
import {
  findReviewCandidates,
  type ReviewCandidate,
} from "@/features/blog/products/review-candidates";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

export type ClickTotals = { recent: number; total: number };

export type ProductUsage = {
  postId: string;
  label: string;
  /** 公開中の版で使っている。false なら下書きだけ */
  isPublished: boolean;
};

export type ProductOutcome = {
  productId: string;
  provider: string;
  month: string;
  orders: number;
  revenueYen: number;
};

export type ProductOverview = BlogProduct & {
  imageUrl: string | null;
  usages: ProductUsage[];
  clicks: ClickTotals;
  outcomeProviders: string[];
};

export type ProductsOverview = {
  products: ProductOverview[];
  postClicks: (ClickTotals & { postId: string; label: string })[];
  outcomes: ProductOutcome[];
  reviewCandidates: ReviewCandidate[];
};

const recentDays = 30;

function sumClicks({ rows }: { rows: ClickTotals[] }): ClickTotals {
  return rows.reduce(
    (sum, { recent, total }) => ({ recent: sum.recent + recent, total: sum.total + total }),
    { recent: 0, total: 0 },
  );
}

/** 成果はリンクを外した後にも確定するので、今は無い提供元も含める。広告でない提供元は、入力済みのときだけ出す。 */
function listOutcomeProviders({
  links,
  clicked,
  entered,
}: {
  links: BlogProductLink[];
  clicked: string[];
  entered: string[];
}) {
  const affiliate = links.filter((link) => link.affiliate).map(({ provider }) => provider);
  const current = new Set(links.map(({ provider }) => provider));
  const removed = clicked.filter((provider) => !current.has(provider));
  return [...new Set([...affiliate, ...removed, ...entered])];
}

export async function getProductsOverview({
  owner: { userId },
  now = new Date(),
}: {
  owner: OwnerActor;
  now?: Date;
}): Promise<ProductsOverview> {
  const draft = alias(blogRevision, "draft");
  const published = alias(blogRevision, "published");
  const today = getTokyoIsoDate({ now });

  const [products, posts, clicks, outcomes] = await Promise.all([
    listProducts({ userId }),
    db
      .select({
        id: blogPost.id,
        slug: blogPost.slug,
        title: blogPost.title,
        publishedAt: blogPost.publishedAt,
        publishedUpdatedAt: blogPost.publishedUpdatedAt,
        draftProductIds: draft.productIds,
        publishedProductIds: published.productIds,
      })
      .from(blogPost)
      .leftJoin(draft, and(eq(draft.postId, blogPost.id), eq(draft.number, blogPost.revision)))
      .leftJoin(published, eq(published.id, blogPost.publishedRevisionId))
      .where(eq(blogPost.userId, userId))
      .orderBy(desc(blogPost.createdAt)),
    db
      .select({
        postId: blogProductClick.postId,
        productId: blogProductClick.productId,
        provider: blogProductClick.provider,
        recent:
          sql<number>`coalesce(sum(${blogProductClick.count}) filter (where ${blogProductClick.day} > ${today}::date - ${recentDays}::int), 0)`.mapWith(
            Number,
          ),
        total: sql<number>`sum(${blogProductClick.count})`.mapWith(Number),
      })
      .from(blogProductClick)
      .innerJoin(blogProduct, eq(blogProduct.id, blogProductClick.productId))
      .where(eq(blogProduct.userId, userId))
      .groupBy(blogProductClick.postId, blogProductClick.productId, blogProductClick.provider),
    db
      .select({
        productId: blogProductOutcome.productId,
        provider: blogProductOutcome.provider,
        month: blogProductOutcome.month,
        orders: blogProductOutcome.orders,
        revenueYen: blogProductOutcome.revenueYen,
      })
      .from(blogProductOutcome)
      .innerJoin(blogProduct, eq(blogProduct.id, blogProductOutcome.productId))
      .where(eq(blogProduct.userId, userId))
      .orderBy(desc(blogProductOutcome.month)),
  ]);

  const labeledPosts = posts.map((post) => ({ ...post, label: post.title || `短文 ${post.slug}` }));

  return {
    products: products.map((product) => {
      const productClicks = clicks.filter(({ productId }) => productId === product.id);
      return {
        ...product,
        imageUrl: product.image
          ? buildAssetUrl({ id: product.image.id, width: product.image.widths[0] })
          : null,
        usages: labeledPosts.flatMap(({ id, label, draftProductIds, publishedProductIds }) => {
          const isPublished = publishedProductIds?.includes(product.id) ?? false;
          const isUsed = isPublished || (draftProductIds?.includes(product.id) ?? false);
          return isUsed ? [{ postId: id, label, isPublished }] : [];
        }),
        clicks: sumClicks({ rows: productClicks }),
        outcomeProviders: listOutcomeProviders({
          links: product.links,
          clicked: productClicks.map(({ provider }) => provider),
          entered: outcomes
            .filter(({ productId }) => productId === product.id)
            .map(({ provider }) => provider),
        }),
      };
    }),
    postClicks: labeledPosts.flatMap(({ id, label, publishedProductIds }) => {
      const rows = clicks.filter(({ postId }) => postId === id);
      const isMeasured = rows.length > 0 || (publishedProductIds?.length ?? 0) > 0;
      return isMeasured ? [{ postId: id, label, ...sumClicks({ rows }) }] : [];
    }),
    outcomes,
    reviewCandidates: findReviewCandidates({
      posts: labeledPosts.flatMap(
        ({ id, label, publishedAt, publishedUpdatedAt, publishedProductIds }) => {
          const lastPublishedAt = publishedUpdatedAt ?? publishedAt;
          if (!publishedProductIds || !lastPublishedAt) return [];
          return [{ id, label, lastPublishedAt, productIds: publishedProductIds }];
        },
      ),
      products,
      now,
    }),
  };
}
