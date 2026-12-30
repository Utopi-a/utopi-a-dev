import { describeStorePage, type StorePage } from "./stores";
import { findTracker } from "./trackers";

// 短縮広告は展開せず、発行時に確認した元 URL を別に登録する。検索結果は商品画像に使わない。
const yahooDestinations = new Map([
  ["https://yahoo.jp/nioujk", "https://store.shopping.yahoo.co.jp/autobacs/4560220592656.html"],
  [
    "https://yahoo.jp/ZmXFi7",
    "https://shopping.yahoo.co.jp/search?p=MacBook%20Pro%20M4%20Pro%2014%E3%82%A4%E3%83%B3%E3%83%81",
  ],
  [
    "https://yahoo.jp/9aeZnn",
    "https://shopping.yahoo.co.jp/search?p=GR86%20%E7%B4%94%E6%AD%A3%20%E7%89%BD%E5%BC%95%E3%83%95%E3%83%83%E3%82%AF",
  ],
]);

function parseWebUrl({ href }: { href: string }): URL | null {
  if (!URL.canParse(href)) return null;
  const url = new URL(href);
  const isPlainWebUrl =
    (url.protocol === "https:" || url.protocol === "http:") &&
    url.port === "" &&
    url.username === "" &&
    url.password === "";
  return isPlainWebUrl ? url : null;
}

/** URL の文字列だけで販売元を判定する。通信はせず、短縮 URL の転送先も調べない。 */
export function describeMerchant({
  href,
  productPage,
}: {
  href: string;
  productPage?: string;
}): StorePage | null {
  const url = parseWebUrl({ href });
  if (!url) return null;

  const destination =
    yahooDestinations.get(href) ??
    (/^https:\/\/yahoo\.jp\/[a-zA-Z0-9_-]+$/.test(href) ? productPage : undefined);
  if (destination) {
    // 商品ページだけを許可し、検索語、クエリ、認証情報を取得先に含めない。
    const url = parseWebUrl({ href: destination });
    const page =
      url && url.hostname === "store.shopping.yahoo.co.jp" && url.pathname.endsWith(".html")
        ? describeStorePage({ url })
        : null;
    return {
      name: "Yahoo!ショッピング",
      affiliate: true,
      metadataUrl: page?.metadataUrl === destination ? destination : undefined,
    };
  }

  const tracker = findTracker({ url });
  if (!tracker) return describeStorePage({ url });

  const { name, destinationParam } = tracker;
  const destinationHref = destinationParam && url.searchParams.get(destinationParam);
  const destinationUrl = destinationHref ? parseWebUrl({ href: destinationHref }) : null;
  const storePage = destinationUrl && describeStorePage({ url: destinationUrl });
  if (!storePage) return { name, affiliate: true };

  const { amazonJp: _directLinkOnly, ...destinationPage } = storePage;
  return { ...destinationPage, affiliate: true };
}
