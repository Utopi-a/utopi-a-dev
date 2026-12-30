type Store = {
  name: string;
  /** 「ホスト名 + パス」全体に一致させ、似たドメインを除く。1 番目のグループは商品や店のコード。 */
  pattern: RegExp;
  codeLabel: string;
  affiliateParam?: string;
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
    affiliateParam: "afid",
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
];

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

  const address = `${url.hostname}${url.pathname}`;
  for (const { name, pattern, codeLabel, affiliateParam } of stores) {
    const code = pattern.exec(address)?.[1];
    if (!code) continue;
    return {
      name,
      title: `${codeLabel}: ${code}`,
      affiliate: Boolean(affiliateParam && url.searchParams.get(affiliateParam)?.trim()),
      metadataUrl: `https://${address}`,
    };
  }
  return null;
}
