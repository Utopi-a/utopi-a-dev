import { ArrowUpRightIcon } from "lucide-react";
import { LinkCardImage } from "@/features/blog/embeds/link-card-image";
import type { describeMerchant } from "@/features/blog/embeds/merchant";
import type { getLinkMetadata } from "@/features/blog/embeds/metadata";
import "./link-card.css";

const storeSuffixes: Record<string, string> = {
  メルカリ: " by メルカリ",
  "Yahoo!オークション": " - Yahoo!オークション",
  "Yahoo!フリマ": "｜Yahoo!フリマ（旧PayPayフリマ）",
  "Yahoo!ショッピング": " - 通販 - Yahoo!ショッピング",
};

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
  const site = merchant?.name || metadata?.siteName || domain;
  const suffix = merchant && storeSuffixes[merchant.name];
  const fetched = metadata?.title;
  const title =
    givenTitle ||
    (suffix && fetched?.endsWith(suffix) ? fetched.slice(0, -suffix.length).trim() : fetched);
  const fallback = merchant ? merchant.title : path;
  const label = title || fallback;
  const shopLabel = label ? `${site}で「${label}」を見る` : site;
  return (
    <a
      href={href}
      target="_blank"
      rel={rel}
      aria-label={
        merchant
          ? `${shopLabel}（新しいタブで開く）`
          : `${label || site}（${domain}、新しいタブで開く）`
      }
      className="blog-link-card"
      data-product={merchant ? "" : undefined}
    >
      {metadata?.image ? <LinkCardImage key={metadata.image} src={metadata.image} /> : null}
      <span className="blog-link-card-body">
        <span className={title ? "blog-link-card-site" : "blog-link-card-title"}>
          <span>{site}</span>
          <ArrowUpRightIcon aria-hidden="true" />
        </span>
        {title ? (
          <span className="blog-link-card-title">{title}</span>
        ) : fallback ? (
          <span className="blog-link-card-detail">{fallback}</span>
        ) : null}
        {!merchant && metadata?.description ? (
          <span className="blog-link-card-description">{metadata.description}</span>
        ) : null}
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
