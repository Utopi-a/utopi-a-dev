type Tracker = {
  name: string;
  /** 「.」で始まる値は、そのドメインのサブドメインすべてに一致する。 */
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
  {
    name: "DMM",
    hosts: ["al.dmm.com"],
    path: /^\/$/,
    requiredParams: ["af_id"],
    destinationParam: "lurl",
  },
  {
    name: "FANZA",
    hosts: ["al.fanza.co.jp", "al.dmm.co.jp"],
    path: /^\/$/,
    requiredParams: ["af_id"],
    destinationParam: "lurl",
  },
  { name: "DLsite", hosts: ["dlaf.jp"], path: /^\/./ },
  { name: "DLsite", hosts: ["www.dlsite.com"], path: /^\/[a-z]+\/dlaf\/?=\/./ },
  { name: "TGアフィリエイト", hosts: ["ad2.trafficgate.net"], path: /^\/t\/r\/./ },
  { name: "JANet", hosts: ["click.j-a-net.jp"], path: /^\/./ },
  {
    name: "AliExpress",
    hosts: ["s.click.aliexpress.com"],
    path: /^\/(?:[es]\/[\w-]+|deep_link\.htm)$/,
    destinationParam: "dl_target_url",
  },
  {
    name: "eBay",
    hosts: ["rover.ebay.com"],
    path: /^\/rover\/1\/./,
    requiredParams: ["campid"],
    destinationParam: "mpre",
  },
  {
    name: "Awin",
    hosts: ["www.awin1.com", "awin1.com"],
    path: /^\/(?:cread|awclick|pclick)\.php$/,
    destinationParam: "ued",
  },
  { name: "Awin", hosts: ["tidd.ly"], path: /^\/\w+$/ },
  {
    name: "ShareASale",
    hosts: ["www.shareasale.com", "shareasale.com"],
    path: /^\/(?:r|u|m-pr)\.cfm$/,
    destinationParam: "urllink",
  },
  {
    name: "CJ",
    hosts: [
      "www.anrdoezrs.net",
      "www.dpbolvw.net",
      "www.jdoqocy.com",
      "www.kqzyfj.com",
      "www.tkqlhce.com",
    ],
    path: /^\/(?:click-\d+-\d+$|links\/\d+\/type\/dlg\/)/,
    destinationParam: "url",
  },
  { name: "impact.com", hosts: [".pxf.io", ".sjv.io"], path: /^\/./, destinationParam: "u" },
  { name: "Partnerize", hosts: ["prf.hn", ".prf.hn"], path: /^\/(?:click|l)\/./ },
  {
    name: "Skimlinks",
    hosts: ["go.redirectingat.com", "go.skimresources.com"],
    path: /^\/$/,
    requiredParams: ["id"],
    destinationParam: "url",
  },
];

export function findTracker({ url }: { url: URL }): Tracker | undefined {
  return trackers.find(
    ({ hosts, path, requiredParams = [] }) =>
      hosts.some((host) =>
        host.startsWith(".") ? url.hostname.endsWith(host) : url.hostname === host,
      ) &&
      path.test(url.pathname) &&
      requiredParams.every((param) => url.searchParams.get(param)),
  );
}
