type Tracker = {
  name: string;
  hosts: string[];
  path: RegExp;
  requiredParams?: string[];
  destinationParam?: string;
};

const trackers: Tracker[] = [
  // 短縮 URL は転送先を調べず、広告の可能性があるものとして扱う。
  { name: "Amazon", hosts: ["amzn.to", "amzn.asia", "a.co"], path: /^\/(?:d\/)?\w+$/ },
  { name: "楽天", hosts: ["a.r10.to", "r10.to"], path: /^\/\w+$/ },
  {
    name: "楽天",
    hosts: ["hb.afl.rakuten.co.jp"],
    path: /^\/[a-z]+\/[\w.]+(?:\/|$)/,
    destinationParam: "pc",
  },
  {
    name: "A8.net",
    hosts: ["px.a8.net", "rpx.a8.net"],
    path: /^\/svt\/ejp$/,
    requiredParams: ["a8mat"],
    destinationParam: "a8ejpredirect",
  },
  {
    name: "もしもアフィリエイト",
    hosts: ["af.moshimo.com", "c.af.moshimo.com"],
    path: /^\/af\/c\/click$/,
    requiredParams: ["a_id"],
    destinationParam: "url",
  },
  {
    name: "バリューコマース",
    hosts: ["ck.jp.ap.valuecommerce.com"],
    path: /^\/servlet\/referral$/,
    requiredParams: ["sid", "pid"],
    destinationParam: "vc_url",
  },
  {
    name: "アクセストレード",
    hosts: ["h.accesstrade.net"],
    path: /^\/sp\/cc$/,
    requiredParams: ["rk"],
  },
  {
    name: "afb",
    hosts: ["t.afi-b.com", "track.affiliate-b.com"],
    path: /^\/visit\.php$/,
    requiredParams: ["a"],
  },
  {
    name: "felmat",
    hosts: ["h.felmat.net", "t.felmat.net"],
    path: /^\/fmcl$/,
    requiredParams: ["ak"],
  },
  {
    name: "リンクシェア",
    hosts: ["click.linksynergy.com"],
    path: /^\/(?:fs-bin\/click|deeplink)$/,
    requiredParams: ["id"],
    destinationParam: "murl",
  },
];

export function findTracker({ url }: { url: URL }): Tracker | undefined {
  return trackers.find(
    ({ hosts, path, requiredParams = [] }) =>
      hosts.includes(url.hostname) &&
      path.test(url.pathname) &&
      requiredParams.every((param) => url.searchParams.get(param)),
  );
}
