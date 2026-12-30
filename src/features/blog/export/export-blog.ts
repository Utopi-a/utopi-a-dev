import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { blogAsset, blogPost, blogProduct, blogRevision } from "@/db/schema/blog";
import type { OwnerActor } from "@/features/blog/model";

export async function findDraftForExport({ owner, postId }: { owner: OwnerActor; postId: string }) {
  const [post] = await db
    .select({
      id: blogPost.id,
      slug: blogPost.slug,
      revision: blogPost.revision,
      kind: blogPost.kind,
      title: blogPost.title,
      excerpt: blogPost.excerpt,
      body: blogPost.body,
      tags: blogPost.tags,
    })
    .from(blogPost)
    .where(and(eq(blogPost.id, postId), eq(blogPost.userId, owner.userId)));
  if (!post) return null;
  return { ...post, excerpt: post.excerpt ?? "", body: post.body ?? "" };
}

/** 画像の暗号化の鍵と持ち主の情報は含めない。 */
export async function exportBlog({ owner }: { owner: OwnerActor }) {
  const [posts, products, assets] = await Promise.all([
    db
      .select({ post: blogPost, published: blogRevision })
      .from(blogPost)
      .leftJoin(blogRevision, eq(blogPost.publishedRevisionId, blogRevision.id))
      .where(eq(blogPost.userId, owner.userId))
      .orderBy(asc(blogPost.createdAt), asc(blogPost.id)),
    db
      .select({
        id: blogProduct.id,
        name: blogProduct.name,
        description: blogProduct.description,
        assetId: blogProduct.assetId,
        links: blogProduct.links,
        createdAt: blogProduct.createdAt,
        updatedAt: blogProduct.updatedAt,
        archivedAt: blogProduct.archivedAt,
      })
      .from(blogProduct)
      .where(eq(blogProduct.userId, owner.userId))
      .orderBy(asc(blogProduct.id)),
    db
      .select({
        id: blogAsset.id,
        fileName: blogAsset.fileName,
        width: blogAsset.width,
        height: blogAsset.height,
        createdAt: blogAsset.createdAt,
      })
      .from(blogAsset)
      .where(eq(blogAsset.userId, owner.userId))
      .orderBy(asc(blogAsset.createdAt), asc(blogAsset.id)),
  ]);
  return {
    posts: posts.map(({ post, published }) => ({
      id: post.id,
      kind: post.kind,
      slug: post.slug,
      sourcePostId: post.sourcePostId,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
      publishedAt: post.publishedAt,
      publishedUpdatedAt: post.publishedUpdatedAt,
      draft: {
        revision: post.revision,
        title: post.title,
        excerpt: post.excerpt ?? "",
        body: post.body ?? "",
        tags: post.tags,
      },
      published: published && {
        revision: published.number,
        title: published.title,
        excerpt: published.excerpt,
        body: published.body,
        tags: published.tags,
      },
    })),
    products,
    assets,
  };
}
