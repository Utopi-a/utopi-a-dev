import type { ReactNode } from "react";
import { getImages } from "@/features/blog/assets/assets";
import { createLinkResolver } from "@/features/blog/embeds/create-link-resolver";
import { extractReferences } from "@/features/blog/markdown/references";
import { renderMarkdown, type TocItem } from "@/features/blog/markdown/render-markdown";
import type { BlogPostKind } from "@/features/blog/model";
import { AffiliateDisclosure, ProductCard } from "@/features/blog/products/product-card";
import { getProducts } from "@/features/blog/products/products";

/** 公開ページと管理画面のプレビューが共に使う本文の描画。見え方を揃えるため、ほかの経路で描画しない。 */
export async function renderPost({
  kind,
  body,
  postId,
}: {
  kind: BlogPostKind;
  body: string;
  /** プレビューでは null。クリックを数えず、見つからない商品をその場に示す */
  postId: string | null;
}): Promise<{ content: ReactNode; toc: TocItem[] }> {
  const { assetIds, productIds } = extractReferences({ body });
  const [images, products] = await Promise.all([
    getImages({ ids: assetIds }),
    getProducts({ ids: productIds }),
  ]);
  const links = createLinkResolver({ kind, postId, images });
  const { content, toc } = renderMarkdown({
    kind,
    body,
    images,
    // 一覧には短文が並ぶので、見出しと脚注の id が重ならないようにする
    idPrefix: kind === "short" && postId ? `${postId}-` : undefined,
    resolveLink: links.resolveLink,
    renderProduct: ({ productId }) => {
      const product = products.get(productId);
      if (product) return <ProductCard product={product} postId={postId} />;
      return postId === null ? <p>商品「{productId}」は登録されていません</p> : null;
    },
  });
  return {
    toc,
    content: (
      <>
        <AffiliateDisclosure
          products={[...products.values()]}
          hasSponsoredLink={links.hasSponsoredLink()}
          hasAmazonAd={links.hasAmazonAd()}
        />
        {content}
      </>
    ),
  };
}
