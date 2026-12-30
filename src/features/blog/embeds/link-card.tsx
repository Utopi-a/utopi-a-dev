import { ExternalLinkIcon, ShoppingBagIcon } from "lucide-react";
import { LinkCardImage } from "@/features/blog/embeds/link-card-image";
import type { describeMerchant } from "@/features/blog/embeds/merchant";
import type { getLinkMetadata } from "@/features/blog/embeds/metadata";
import "./link-card.css";

export function LinkCard({
  href,
  title: givenTitle,
  merchant,
  rel,
  metadata = null,
}: {
  href: string;
  /** 原稿で付けた名前。取得した題名より優先する */
  title?: string;
  merchant: ReturnType<typeof describeMerchant>;
  rel: string;
  metadata?: Awaited<ReturnType<typeof getLinkMetadata>>;
}) {
  const { domain, path } = describeUrl({ href });
  const title =
    givenTitle ||
    metadata?.title ||
    (merchant ? merchant.title || `${merchant.name}の商品ページ` : path || domain);
  return (
    <a
      href={href}
      target="_blank"
      rel={rel}
      aria-label={
        merchant
          ? `${merchant.name}で「${title}」を見る（新しいタブで開く）`
          : `${title}（${domain}、新しいタブで開く）`
      }
      className="blog-link-card"
      data-product={merchant ? "" : undefined}
    >
      {metadata?.image ? (
        <LinkCardImage key={metadata.image} src={metadata.image} />
      ) : merchant ? (
        <span className="blog-shop-symbol" aria-hidden>
          <ShoppingBagIcon />
        </span>
      ) : null}
      <span className="blog-link-card-body">
        <span className="blog-link-card-title">{title}</span>
        {metadata?.description ? (
          <span className="blog-link-card-description">{metadata.description}</span>
        ) : null}
        <span className={merchant ? "blog-link-card-shop" : "blog-link-card-site"}>
          <span>{merchant ? `${merchant.name}で見る` : metadata?.siteName || domain}</span>
          <ExternalLinkIcon aria-hidden="true" />
        </span>
      </span>
    </a>
  );
}

function describeUrl({ href }: { href: string }) {
  const { hostname, pathname } = new URL(href);
  const path = pathname.replace(/^\/|\/$/g, "");
  return { domain: hostname.replace(/^www\./, ""), path: decodePath(path) };
}

function decodePath(path: string) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
