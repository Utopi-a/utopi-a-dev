import { describeStorePage, type StorePage } from "./stores";
import { findTracker } from "./trackers";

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
export function describeMerchant({ href }: { href: string }): StorePage | null {
  const url = parseWebUrl({ href });
  if (!url) return null;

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
