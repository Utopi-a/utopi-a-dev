import type { BlogProductLink } from "@/db/schema/blog";
import { buildAssetUrl } from "@/features/blog/assets/asset-url";
import type { BlogProduct } from "@/features/blog/model";
import { ProductLink } from "@/features/blog/products/product-link";
import { isAffiliateEnabled } from "@/features/blog/products/products";
import "./product-card.css";

function getVisibleLinks({ product }: { product: BlogProduct }): BlogProductLink[] {
  if (product.isArchived) return [];
  return product.links.filter(({ affiliate }) => !affiliate || isAffiliateEnabled());
}

export function ProductCard({ product, postId }: { product: BlogProduct; postId: string | null }) {
  const { id, name, description, image, links, isArchived } = product;
  const visibleLinks = getVisibleLinks({ product });
  const hiddenProviders =
    postId === null && !isArchived
      ? links.filter((link) => !visibleLinks.includes(link)).map(({ provider }) => provider)
      : [];

  return (
    <div className="blog-product-card">
      {image ? (
        // biome-ignore lint/performance/noImgElement: 取り下げた画像を /_next/image の共有 cache に残さない
        <img
          src={buildAssetUrl({ id: image.id })}
          srcSet={image.widths
            .map((width) => `${buildAssetUrl({ id: image.id, width })} ${width}w`)
            .join(", ")}
          sizes="8rem"
          width={image.width}
          height={image.height}
          alt=""
          loading="lazy"
          decoding="async"
          className="blog-product-image"
        />
      ) : null}
      <div className="blog-product-body">
        <div className="blog-product-name">{name}</div>
        {description ? <div className="blog-product-description">{description}</div> : null}
        {visibleLinks.length > 0 ? (
          <div className="blog-product-links">
            {visibleLinks.map((link) => (
              <ProductLink key={link.provider} link={link} postId={postId} product={{ id, name }} />
            ))}
          </div>
        ) : null}
        {isArchived ? (
          <div className="blog-product-note">この商品の取り扱いは終了しました</div>
        ) : null}
        {hiddenProviders.length > 0 ? (
          <div className="blog-product-note">
            公開ページに出ない広告リンク: {hiddenProviders.join("、")}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function AffiliateDisclosure({
  products,
  hasSponsoredLink = false,
}: {
  products: BlogProduct[];
  /** 商品として登録していない広告リンクが本文にある */
  hasSponsoredLink?: boolean;
}) {
  const hasAffiliateLink =
    hasSponsoredLink ||
    products.some((product) => getVisibleLinks({ product }).some(({ affiliate }) => affiliate));
  if (!hasAffiliateLink) return null;
  return <div className="blog-affiliate-disclosure">この記事には広告リンクが含まれます</div>;
}
