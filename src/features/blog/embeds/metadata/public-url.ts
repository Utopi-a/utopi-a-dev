import ipaddr from "ipaddr.js";
import { describeMerchant } from "@/features/blog/embeds/merchant";
import { siteMetadataConfig } from "@/features/portfolio/site-metadata";

const MAX_URL_LENGTH = 2_048;
// 公開サイトが無いと分かっている名前。DNS に問い合わせる前に除く
const NON_PUBLIC_DOMAINS = [
  "arpa",
  "example",
  "example.co.jp",
  "example.com",
  "example.jp",
  "example.net",
  "example.org",
  "internal",
  "invalid",
  "lan",
  "local",
  "localhost",
  "onion",
  "test",
];
const OWN_DOMAIN = new URL(siteMetadataConfig.siteUrl).hostname.replace(/^www\./, "");

// サーバーが開くと、読者のいないクリックが広告の計測に入る
const TRACKING_DOMAINS = [
  "a8.net",
  "accesstrade.net",
  "af.moshimo.com",
  "afi-b.com",
  "affiliate-b.com",
  "felmat.net",
  "al.dmm.co.jp",
  "al.dmm.com",
  "al.fanza.co.jp",
  "a.co",
  "amzn.asia",
  "amzn.to",
  "yahoo.jp",
  "bit.ly",
  "t.co",
  "tinyurl.com",
  "anrdoezrs.net",
  "awin1.com",
  "ck.jp.ap.valuecommerce.com",
  "doubleclick.net",
  "go.skimresources.com",
  "rover.ebay.com",
  "sjv.io",
  "pxf.io",
  "tidd.ly",
  "j-a-net.jp",
  "dlaf.jp",
  "dpbolvw.net",
  "go.redirectingat.com",
  "googleadservices.com",
  "hb.afl.rakuten.co.jp",
  "jdoqocy.com",
  "kqzyfj.com",
  "linksynergy.com",
  "prf.hn",
  "r10.to",
  "s.click.aliexpress.com",
  "shareasale.com",
  "tkqlhce.com",
  "trafficgate.net",
];

const SECRET_PARAMETER =
  /token|secret|passw|signature|credential|session|jwt|api[-_]?key|access[-_]?key|^(auth|key|pwd|sid|sig)$/i;

function isWithin({ hostname, domains }: { hostname: string; domains: string[] }): boolean {
  return domains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
}

function isTrackingUrl({ url }: { url: URL }): boolean {
  return (
    isWithin({ hostname: url.hostname, domains: TRACKING_DOMAINS }) ||
    describeMerchant({ href: url.href })?.affiliate === true ||
    (/(^|\.)amazon\.[a-z.]+$/.test(url.hostname) && url.searchParams.has("tag")) ||
    (isWithin({ hostname: url.hostname, domains: ["rakuten.co.jp"] }) &&
      url.searchParams.get("scid")?.startsWith("af_") === true)
  );
}

/** 外部の公開サイトを指す https の URL だけを返す。名前解決の結果は isPublicAddress で別に確かめる。 */
export function parsePublicUrl({ href, base }: { href: string; base?: URL }): URL | null {
  if (href.length > MAX_URL_LENGTH || !URL.canParse(href, base)) return null;
  const url = new URL(href, base);
  const { hostname } = url;
  // URL は 127.1 や 0x7f000001 も IPv4 の表記にそろえる。IP の直書きは接続時の名前解決を通らないので拒む
  const isIpAddress = hostname.startsWith("[") || ipaddr.isValid(hostname);
  if (
    url.protocol !== "https:" ||
    url.port !== "" ||
    url.username !== "" ||
    url.password !== "" ||
    isIpAddress ||
    !hostname.includes(".") ||
    hostname.endsWith(".") ||
    isWithin({ hostname, domains: [...NON_PUBLIC_DOMAINS, OWN_DOMAIN] }) ||
    isTrackingUrl({ url })
  ) {
    return null;
  }
  return url;
}

/** サーバーから開いてよいページの URL だけを返す。限定公開の鍵らしい値を含む URL は開かない。 */
export function parsePageUrl(input: { href: string; base?: URL }): URL | null {
  const url = parsePublicUrl(input);
  const hasSecret = [...(url?.searchParams.keys() ?? [])].some((name) =>
    SECRET_PARAMETER.test(name),
  );
  // Amazon の商品情報は、設定済みの公式 API だけから取得する
  if (url && /(^|\.)amazon\.[a-z.]+$/.test(url.hostname)) return null;
  return hasSecret ? null : url;
}

const GLOBAL_UNICAST_V6 = ipaddr.parseCIDR("2000::/3");

export function isPublicAddress({ address }: { address: string }): boolean {
  if (!ipaddr.isValid(address)) return false;
  const parsed = ipaddr.parse(address);
  // range() は未割り当ての IPv6（::7f00:1 など）も unicast と答えるので、割り当て済みの範囲に絞る
  return (
    parsed.range() === "unicast" && (parsed.kind() === "ipv4" || parsed.match(GLOBAL_UNICAST_V6))
  );
}
