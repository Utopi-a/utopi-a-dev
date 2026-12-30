import { Suspense } from "react";
import { buildAssetUrl } from "@/features/blog/assets/asset-url";
import { getAmazonMetadata } from "@/features/blog/embeds/amazon";
import { LinkCard } from "@/features/blog/embeds/link-card";
import { renderMediaEmbed } from "@/features/blog/embeds/media";
import { describeMerchant } from "@/features/blog/embeds/merchant";
import { getLinkMetadata } from "@/features/blog/embeds/metadata";
import type { BodyLink, ResolveLink } from "@/features/blog/markdown/resolve-links";
import type { BlogImage, BlogPostKind } from "@/features/blog/model";
import { isAffiliateEnabled } from "@/features/blog/products/products";
import { EmbedCard } from "./media/embed-card";

/** 短文は一覧に何件も並ぶので、1 件あたりの取得を少なくする。 */
const MAX_METADATA_URLS = { article: 8, short: 2 } satisfies Record<BlogPostKind, number>;

// Creators API は 10 商品ずつ、1 秒に 1 回。4 秒の期限内に最大 4 回照会できる。
const MAX_AMAZON_ITEMS = { article: 40, short: 2 } satisfies Record<BlogPostKind, number>;

const SPONSORED_REL = ["sponsored", "nofollow", "noopener"];

type Merchant = ReturnType<typeof describeMerchant>;

/** 1 つの本文の、商品として登録していないリンクの見せ方を決める。 */
export function createLinkResolver({
  kind,
  postId,
  images,
}: {
  images: ReadonlyMap<string, BlogImage>;
  kind: BlogPostKind;
  /** プレビューでは null。下書きの URL を外部へ送らない */
  postId: string | null;
}) {
  const isPreview = postId === null;
  const amazonItems = new Set<string>();
  const metadataUrls = new Set<string>();
  let hasSponsoredLink = false;
  let hasAmazonAd = false;

  function reserveMetadataSource({
    href,
    card,
    merchant,
  }: Pick<BodyLink, "href" | "card"> & { merchant: Merchant }) {
    if (isPreview) return null;
    const amazon = merchant?.amazonJp;
    if (amazon) {
      if (amazon.tag !== process.env.AMAZON_CREATORS_PARTNER_TAG) return null;
      if (!amazonItems.has(amazon.asin) && amazonItems.size >= MAX_AMAZON_ITEMS[kind]) return null;
      amazonItems.add(amazon.asin);
      return amazon;
    }
    const url = findMetadataUrl({ href, card, merchant });
    if (!url) return null;
    if (!metadataUrls.has(url) && metadataUrls.size >= MAX_METADATA_URLS[kind]) return null;
    metadataUrls.add(url);
    return url;
  }

  const resolveLink: ResolveLink = ({ href, label, imageId, productPage, card, isStandalone }) => {
    const merchant = describeMerchant({ href, productPage });
    const isSponsored = card === "ad" || merchant?.affiliate === true;
    if (isSponsored && !isAffiliateEnabled()) {
      const name = merchant?.name ?? new URL(href).hostname;
      if (!isStandalone || label) {
        const note = isPreview ? "（公開ページに出ない広告リンク）" : "";
        return { type: "unlink", name, note };
      }
      const note = <div className="blog-product-note">公開ページに出ない広告リンク: {name}</div>;
      return { type: "embed", content: isPreview ? note : null };
    }
    if (isSponsored) {
      hasSponsoredLink = true;
      if (merchant?.name === "Amazon") hasAmazonAd = true;
    }
    if (!isStandalone || (label !== undefined && !merchant && !card)) {
      return isSponsored ? { type: "link", rel: SPONSORED_REL } : null;
    }

    const rel = isSponsored ? SPONSORED_REL.join(" ") : "noopener";
    const media = card ? null : renderMediaEmbed({ href, preview: isPreview, rel });
    if (media) return { type: "embed", content: media };
    const props = {
      href,
      title: label,
      merchant,
      rel,
    };
    const photo = imageId && images.get(imageId);
    if (photo) {
      const width = photo.widths.find((w) => w >= 352);
      const image = buildAssetUrl({ id: photo.id, width });
      return { type: "embed", content: <LinkCard {...props} metadata={{ image }} /> };
    }
    const source = reserveMetadataSource({ href, card, merchant });
    return {
      type: "embed",
      content: source ? (
        <Suspense fallback={<LinkCard {...props} />}>
          <LinkCardWithMetadata {...props} source={source} preferCard={!!card} />
        </Suspense>
      ) : (
        <LinkCard {...props} />
      ),
    };
  };

  return { resolveLink, hasSponsoredLink: () => hasSponsoredLink, hasAmazonAd: () => hasAmazonAd };
}

async function LinkCardWithMetadata({
  source,
  preferCard,
  ...card
}: Omit<Parameters<typeof LinkCard>[0], "metadata"> & {
  source: string | Parameters<typeof getAmazonMetadata>[0];
  preferCard: boolean;
}) {
  // 取得の失敗でページごとエラーにしない
  if (typeof source !== "string") {
    const product = await getAmazonMetadata(source).catch(() => null);
    return <LinkCard {...card} metadata={product} />;
  }
  const metadata = await getLinkMetadata({ href: source, preferCard }).catch(() => null);
  if (metadata?.embed) return <EmbedCard href={card.href} embed={metadata.embed} preview={false} />;
  return <LinkCard {...card} metadata={metadata} />;
}

/**
 * 店のリンクは、計測を通らないと分かっている URL だけを使う。
 * ほかは秘密の値を送らないよう、utm_ で始まる項目を除いてもページ番号や ID 以外が残る場合は取得しない。
 */
function findMetadataUrl({
  href,
  card,
  merchant,
}: Pick<BodyLink, "href" | "card"> & { merchant: Merchant }) {
  // 計測用と判定できない広告の URL は、開くとクリックに数えられるかもしれない
  if (card === "ad" && !merchant?.affiliate) return null;
  if (merchant) return merchant.metadataUrl ?? null;
  const url = new URL(href);
  url.hash = "";
  for (const [key, value] of [...url.searchParams]) {
    if (/^utm_/.test(key) || (url.hostname.endsWith(".slideshare.net") && key === "from_search"))
      url.searchParams.delete(key);
    else if (url.hostname === "speakerdeck.com" && key === "slide" && /^[1-9]\d{0,3}$/.test(value))
      continue;
    else if (!/^(?:id|pid|p)$/.test(key) || !/^\d{1,20}$/.test(value)) return null;
  }
  return url.port === "" ? url.href : null;
}
