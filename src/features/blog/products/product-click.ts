import { and, arrayContains, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { blogPost, blogProduct, blogProductClick, blogRevision } from "@/db/schema/blog";
import { providerSchema } from "@/features/blog/products/product-input";
import { blogIdSchema, blogProductIdSchema } from "@/features/blog/schema";
import { readLimitedJson } from "@/features/music/submit-listens/read-limited-json";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

const maxClickBytes = 1024;

const productClickSchema = z.object({
  postId: blogIdSchema,
  productId: blogProductIdSchema,
  provider: providerSchema,
});

type ProductClick = z.infer<typeof productClickSchema>;

function respond({ status }: { status: number }) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

async function countProductClick({ postId, productId, provider }: ProductClick) {
  const [counted] = await db
    .select({ postId: blogPost.id })
    .from(blogPost)
    .innerJoin(blogRevision, eq(blogRevision.id, blogPost.publishedRevisionId))
    .innerJoin(blogProduct, eq(blogProduct.id, productId))
    .where(
      and(
        eq(blogPost.id, postId),
        arrayContains(blogRevision.productIds, [productId]),
        sql`${blogProduct.links} @> ${JSON.stringify([{ provider }])}::jsonb`,
      ),
    );
  if (!counted) return;

  await db
    .insert(blogProductClick)
    .values({ postId, productId, provider, day: getTokyoIsoDate(), count: 1 })
    .onConflictDoUpdate({
      target: [
        blogProductClick.postId,
        blogProductClick.productId,
        blogProductClick.provider,
        blogProductClick.day,
      ],
      set: { count: sql`${blogProductClick.count} + 1` },
    });
}

/** 数えなかった理由は返さない。未公開の記事や商品の有無を外から調べられるようにしないため。 */
export async function receiveProductClick({ request }: { request: Request }): Promise<Response> {
  if (request.headers.get("sec-fetch-site") !== "same-origin") return respond({ status: 403 });

  const json = await readLimitedJson({ request, maxBytes: maxClickBytes });
  const click = productClickSchema.safeParse(json.ok ? json.body : null);
  if (!click.success) return respond({ status: 204 });

  try {
    await countProductClick(click.data);
  } catch {
    // Drizzle の例外は SQL の引数を持つので、中身をログに出さない
    console.error("[blog] 商品のクリックを記録できませんでした");
    return respond({ status: 503 });
  }
  return respond({ status: 204 });
}
