type Store = {
  name: string;
  /** 「ホスト名 + パス」全体に一致させ、似たドメインを除く。1 番目のグループは商品や店のコード。 */
  pattern: RegExp;
  codeLabel: string;
  /** 商品コードがパスではなくクエリにあるとき、「?名前=値」としてパスの後ろに加える。 */
  codeParam?: string;
};

export type StorePage = {
  name: string;
  title?: string;
  affiliate: boolean;
  metadataUrl?: string;
  /** 記事に直接貼られた amazon.co.jp の tag つき商品リンクだけに付ける。 */
  amazonJp?: { asin: string; tag: string };
};

const stores: Store[] = [
  {
    name: "楽天市場",
    pattern: /^item\.rakuten\.co\.jp\/[\w-]+\/([\w-]+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "楽天市場",
    pattern: /^(?:item|www)\.rakuten\.co\.jp\/([\w-]+)\/?$/,
    codeLabel: "ショップ",
  },
  {
    name: "楽天ブックス",
    pattern: /^books\.rakuten\.co\.jp\/(?:rb|rk)\/([\da-f-]+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "Yahoo!ショッピング",
    pattern: /^store\.shopping\.yahoo\.co\.jp\/[\w-]+\/([\w-]+)\.html$/,
    codeLabel: "商品コード",
  },
  {
    name: "Yahoo!ショッピング",
    pattern: /^store\.shopping\.yahoo\.co\.jp\/([\w-]+)\/?$/,
    codeLabel: "ストア",
  },
  {
    name: "メルカリ",
    pattern: /^jp\.mercari\.com\/(?:item|shops\/product)\/(\w+)\/?$/,
    codeLabel: "商品ID",
  },
  {
    name: "ヨドバシ.com",
    pattern: /^www\.yodobashi\.com\/product\/(\d+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "ビックカメラ.com",
    pattern: /^www\.biccamera\.com\/bc\/item\/(\d+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "モノタロウ",
    pattern: /^www\.monotaro\.com\/p\/(\d+\/\d+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "ZOZOTOWN",
    pattern: /^zozo\.jp\/shop\/[\w-]+\/goods(?:-sale)?\/(\d+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "BOOTH",
    pattern: /^(?:booth\.pm\/[a-z]{2}(?:-[a-z]{2})?|[a-z\d-]+\.booth\.pm)\/items\/(\d+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "駿河屋",
    pattern: /^www\.suruga-ya\.jp\/product\/detail\/(\w+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "価格.com",
    pattern: /^kakaku\.com\/item\/([JK]\d+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "Steam",
    pattern: /^store\.steampowered\.com\/app\/(\d+)(?:\/[^/]*)?\/?$/,
    codeLabel: "アプリID",
  },
  {
    name: "App Store",
    pattern: /^apps\.apple\.com\/(?:[a-z]{2}\/)?app\/(?:[^/]+\/)?id(\d+)\/?$/,
    codeLabel: "アプリID",
  },
  {
    name: "Apple Books",
    pattern: /^books\.apple\.com\/(?:[a-z]{2}\/)?(?:book|audiobook)\/(?:[^/]+\/)?id(\d+)\/?$/,
    codeLabel: "ブックID",
  },
  {
    name: "Google Play",
    pattern: /^play\.google\.com\/store\/apps\/details\?id=([a-zA-Z]\w*(?:\.\w+)+)$/,
    codeLabel: "アプリID",
    codeParam: "id",
  },
  {
    name: "My Nintendo Store",
    pattern: /^store-jp\.nintendo\.com\/item\/[a-z-]+\/(\w+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "PlayStation Store",
    pattern:
      /^store\.playstation\.com\/[a-z]{2}(?:-[a-z]+)?-[a-z]{2}\/(?:concept|product)\/([\w-]+)\/?$/,
    codeLabel: "商品ID",
  },
  {
    name: "Epic Games Store",
    pattern: /^store\.epicgames\.com\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?p\/([\w-]+)\/?$/,
    codeLabel: "商品ID",
  },
  {
    name: "GOG.com",
    pattern: /^www\.gog\.com\/(?:[a-z]{2}\/)?game\/(\w+)\/?$/,
    codeLabel: "商品ID",
  },
  {
    name: "Humble Store",
    pattern: /^www\.humblebundle\.com\/store\/(?!search$|promo$)([\w-]+)\/?$/,
    codeLabel: "商品ID",
  },
  {
    name: "DMMブックス",
    pattern: /^book\.dmm\.com\/product\/\d+\/(\w+)\/?$/,
    codeLabel: "商品ID",
  },
  {
    name: "DLsite",
    pattern:
      /^www\.dlsite\.com\/(?:home|comic|soft|app)\/(?:work|announce)\/=\/product_id\/([A-Z]{2}\d+)(?:\.html)?\/?$/,
    codeLabel: "作品番号",
  },
  {
    name: "BOOK☆WALKER",
    pattern: /^bookwalker\.jp\/(de[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\/?$/,
    codeLabel: "商品ID",
  },
  {
    name: "紀伊國屋書店",
    pattern: /^www\.kinokuniya\.co\.jp\/f\/dsg-\d+-([\dA-Z-]+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "honto",
    pattern: /^honto\.jp\/(?:netstore|ebook)\/pd(?:-book)?_(\d+)\.html$/,
    codeLabel: "商品番号",
  },
  {
    name: "タワーレコード",
    pattern: /^tower\.jp\/item\/(\d+)(?:\/[^/]*)?\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "HMV&BOOKS",
    pattern: /^www\.hmv\.co\.jp\/(?:[^/]+\/)*(?:[^/]+_)?item_(?:[^/]*_)?(\d+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "サウンドハウス",
    pattern: /^www\.soundhouse\.co\.jp\/(?:en\/)?products\/detail\/item\/(\d+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "無印良品",
    pattern: /^www\.muji\.com\/jp\/ja\/store\/cmdty\/detail\/(?:[^/]+\/)?(\d+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "ユニクロ",
    pattern: /^www\.uniqlo\.com\/[a-z]{2}\/[a-z]{2}\/products\/(E\d+-\d+)(?:\/\d+)?\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "GU",
    pattern: /^www\.gu-global\.com\/[a-z]{2}\/[a-z]{2}\/products\/(E\d+-\d+)(?:\/\d+)?\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "ニトリネット",
    pattern: /^www\.nitori-net\.jp\/ec\/product\/(\w+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "IKEA",
    pattern: /^www\.ikea\.com\/[a-z]{2}\/[a-z]{2}\/p\/(?:[^/]+-)?(s?\d{8})\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "LOHACO",
    pattern: /^lohaco\.yahoo\.co\.jp\/store\/[\w-]+\/item\/([\w-]+)\/?$/,
    codeLabel: "商品コード",
  },
  {
    name: "秋月電子通商",
    pattern: /^akizukidenshi\.com\/catalog\/g\/g(\d+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "スイッチサイエンス",
    pattern: /^www\.switch-science\.com\/(?:collections\/[^/]+\/)?products\/(\d+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "Yahoo!オークション",
    pattern: /^(?:page\.)?auctions\.yahoo\.co\.jp\/jp\/auction\/([a-z]?\d+)\/?$/,
    codeLabel: "商品ID",
  },
  {
    name: "Yahoo!フリマ",
    pattern: /^paypayfleamarket\.yahoo\.co\.jp\/item\/(z\d+)\/?$/,
    codeLabel: "商品ID",
  },
  {
    name: "楽天ラクマ",
    pattern: /^item\.fril\.jp\/([\da-f]{32})\/?$/,
    codeLabel: "商品ID",
  },
  {
    name: "minne",
    pattern: /^minne\.com\/items\/(\d+)\/?$/,
    codeLabel: "作品番号",
  },
  {
    name: "Creema",
    pattern: /^www\.creema\.jp\/item\/(\d+)\/detail\/?$/,
    codeLabel: "作品番号",
  },
  {
    name: "AliExpress",
    pattern: /^(?:[a-z]{2,3}\.)?aliexpress\.com\/item\/(?:[^/]+\/)?(\d+)\.html$/,
    codeLabel: "商品番号",
  },
  {
    name: "eBay",
    pattern: /^www\.ebay\.(?:com|co\.uk|de|fr|it|es|ca|com\.au)\/itm\/(?:[^/]+\/)?(\d+)\/?$/,
    codeLabel: "商品番号",
  },
  {
    name: "Etsy",
    pattern: /^www\.etsy\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?listing\/(\d+)(?:\/[^/]*)?\/?$/,
    codeLabel: "商品番号",
  },
];

/** 計測用の転送を通らず、販売サイトの URL に付くパラメータで分かる広告リンク。 */
const affiliateSites: { name: string; host: RegExp; params: string[]; value?: RegExp }[] = [
  { name: "楽天", host: /(?:^|\.)rakuten\.co\.jp$/, params: ["scid"], value: /^af_/ },
  { name: "メルカリ", host: /^jp\.mercari\.com$/, params: ["afid"] },
  { name: "eBay", host: /^www\.ebay\.(?:com|co\.uk|de|fr|it|es|ca|com\.au)$/, params: ["campid"] },
  {
    name: "AliExpress",
    host: /(?:^|\.)aliexpress\.com$/,
    params: ["aff_short_key", "aff_fsk", "aff_trace_key"],
  },
  { name: "Apple", host: /^(?:apps|books|tv|music|podcasts)\.apple\.com$/, params: ["at"] },
  { name: "Humble Store", host: /^www\.humblebundle\.com$/, params: ["partner"] },
  { name: "Epic Games Store", host: /^store\.epicgames\.com$/, params: ["epic_creator_id"] },
];

function findAffiliateSite({ url }: { url: URL }) {
  return affiliateSites.find(
    ({ host, params, value = /./ }) =>
      host.test(url.hostname) &&
      params.some((param) => value.test(url.searchParams.get(param)?.trim() ?? "")),
  );
}

const amazonHost = /^(?:www\.|m\.)?amazon\.(?:co\.jp|com|co\.uk|de|fr|it|es|ca|com\.au)$/;
const amazonProductPath =
  /^(?:\/-\/[a-z]{2}(?:_[A-Z]{2})?)?(?:\/([^/]+))?\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Za-z\d]{10})(?:\/|$)/;

function readSlug({ slug }: { slug: string }): string | undefined {
  try {
    return (
      decodeURIComponent(slug)
        .replace(/[-\s]+/g, " ")
        .trim() || undefined
    );
  } catch {
    return undefined;
  }
}

function describeAmazonPage({ url }: { url: URL }): StorePage | null {
  const product = amazonProductPath.exec(url.pathname);
  const tag = url.searchParams.get("tag")?.trim();
  const affiliate = Boolean(tag);
  if (!product) return affiliate ? { name: "Amazon", affiliate } : null;

  const slug = product[1];
  const asin = product[2].toUpperCase();
  const title = (slug && readSlug({ slug })) || `ASIN: ${asin}`;
  // Amazon の商品ページは自動取得の対象にしないため、metadataUrl を返さない。
  const page = { name: "Amazon", title, affiliate };
  const isJapan = url.hostname.endsWith("amazon.co.jp");
  return isJapan && tag ? { ...page, amazonJp: { asin, tag } } : page;
}

export function describeStorePage({ url }: { url: URL }): StorePage | null {
  if (amazonHost.test(url.hostname)) return describeAmazonPage({ url });

  const affiliateSite = findAffiliateSite({ url });
  const path = `${url.hostname}${url.pathname}`;
  for (const { name, pattern, codeLabel, codeParam } of stores) {
    const address = codeParam ? `${path}?${codeParam}=${url.searchParams.get(codeParam)}` : path;
    const code = pattern.exec(address)?.[1];
    if (!code) continue;
    return {
      name,
      title: `${codeLabel}: ${code}`,
      affiliate: Boolean(affiliateSite),
      metadataUrl: `https://${address}`,
    };
  }
  return affiliateSite ? { name: affiliateSite.name, affiliate: true } : null;
}
