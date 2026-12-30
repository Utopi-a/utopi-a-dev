import { z } from "zod";
import { describeMerchant } from "./merchant";

const TOKEN_URL = "https://api.amazon.co.jp/auth/o2/token";
const ITEMS_URL = "https://creatorsapi.amazon/catalog/v1/getItems";
const MARKETPLACE = "www.amazon.co.jp";
const TIMEOUT_MS = 4_000;
// 利用開始時の上限は 1 秒 1 回。1 ページに並ぶ複数の商品を 1 回（上限 10 件）で取得する
const BATCH_WAIT_MS = 20;
const MAX_BATCH_ITEMS = 10;
const REQUEST_INTERVAL_MS = 1_000;
// 規約上の保存期限は 24 時間。呼び出し側のページの cache に残る時間を見込んで短くする
const ITEM_TTL_MS = 60 * 60_000;
const FAILURE_TTL_MS = 5 * 60_000;
const TOKEN_EXPIRY_MARGIN_MS = 60_000;
const MAX_CACHED_ITEMS = 200;

type AmazonMetadata = { detailPageURL: string; title?: string; image?: string };
type Items = Map<string, AmazonMetadata>;

const tokenResponse = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
});
const itemList = z.object({ items: z.array(z.unknown()) }).nullish();
// 公式文書の中で、応答例の名前が itemsResult（Using cURL）と itemResults（GetItems）に分かれている
const itemsResponse = z.object({ itemsResult: itemList, itemResults: itemList });
const itemResponse = z.object({
  asin: z.string(),
  detailPageURL: z.string(),
  itemInfo: z.object({ title: z.object({ displayValue: z.string() }).nullish() }).nullish(),
  images: z
    .object({ primary: z.object({ large: z.object({ url: z.string() }).nullish() }).nullish() })
    .nullish(),
});

const itemCache = new Map<string, { expiresAt: number; value: Promise<AmazonMetadata | null> }>();
let token: { expiresAt: number; value: Promise<string> } | undefined;
let nextRequestAt = 0;
let batch: { asins: Set<string>; items: Promise<Items> } | undefined;

function getConfig() {
  const {
    AMAZON_CREATORS_CLIENT_ID: clientId,
    AMAZON_CREATORS_CLIENT_SECRET: clientSecret,
    AMAZON_CREATORS_PARTNER_TAG: partnerTag,
  } = process.env;
  return clientId && clientSecret && partnerTag ? { clientId, clientSecret, partnerTag } : null;
}
type Config = NonNullable<ReturnType<typeof getConfig>>;

async function postJson({
  url,
  headers,
  body,
  signal,
}: {
  url: string;
  headers?: Record<string, string>;
  body: unknown;
  signal: AbortSignal;
}): Promise<unknown> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    redirect: "error",
    cache: "no-store",
    signal,
  });
  if (response.status === 401 && url === ITEMS_URL) token = undefined;
  if (!response.ok) throw new Error(`Amazon responded with ${response.status}`);
  return response.json();
}

function getToken({ config, signal }: { config: Config; signal: AbortSignal }) {
  if (token && token.expiresAt > Date.now()) return token.value;
  const requestedAt = Date.now();
  const value = postJson({
    url: TOKEN_URL,
    body: {
      grant_type: "client_credentials",
      client_id: config.clientId,
      client_secret: config.clientSecret,
      scope: "creatorsapi::default",
    },
    signal,
  }).then((body) => {
    const { access_token, expires_in } = tokenResponse.parse(body);
    current.expiresAt = requestedAt + expires_in * 1_000 - TOKEN_EXPIRY_MARGIN_MS;
    return access_token;
  });
  const current = { expiresAt: requestedAt + FAILURE_TTL_MS, value };
  token = current;
  return value;
}

function isImageUrl(value: string) {
  const url = URL.parse(value);
  return (
    url?.href === value &&
    url.origin === "https://m.media-amazon.com" &&
    url.pathname.startsWith("/images/") &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash
  );
}

async function fetchItems({ asins, config }: { asins: string[]; config: Config }): Promise<Items> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const accessToken = await getToken({ config, signal });
  // 短文が一覧に並ぶと、10 件を超える商品が同じタイミングで読み込まれる
  const now = Date.now();
  const wait = Math.max(0, nextRequestAt - now);
  // 商品が無かった結果と同じ 1 時間ではなく、失敗として 5 分だけ保持させる
  if (wait >= TIMEOUT_MS) throw new Error("Amazon request queue is full");
  nextRequestAt = now + wait + REQUEST_INTERVAL_MS;
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  signal.throwIfAborted();
  const body = await postJson({
    url: ITEMS_URL,
    headers: { Authorization: `Bearer ${accessToken}`, "x-marketplace": MARKETPLACE },
    body: {
      itemIds: asins,
      itemIdType: "ASIN",
      marketplace: MARKETPLACE,
      partnerTag: config.partnerTag,
      resources: ["images.primary.large", "itemInfo.title"],
    },
    signal,
  });
  const { itemsResult, itemResults } = itemsResponse.parse(body);
  const items: Items = new Map();
  for (const entry of (itemsResult ?? itemResults)?.items ?? []) {
    const item = itemResponse.safeParse(entry).data;
    if (!item) continue;
    // 原稿の広告と同じ商品・タグの応答だけを採用する
    const href = item.detailPageURL;
    const url = URL.parse(href);
    if (
      url?.origin !== "https://www.amazon.co.jp" ||
      url.href !== href ||
      url.searchParams.getAll("tag").length !== 1 ||
      url.searchParams.get("tag") !== config.partnerTag ||
      describeMerchant({ href })?.amazonJp?.asin !== item.asin
    )
      continue;
    const title = item.itemInfo?.title?.displayValue.trim();
    const image = item.images?.primary?.large?.url;
    const metadata = {
      ...(title && { title }),
      ...(image && isImageUrl(image) && { image }),
    };
    if (Object.keys(metadata).length > 0)
      items.set(item.asin, { ...metadata, detailPageURL: href });
  }
  return items;
}

async function loadItem({ asin, config }: { asin: string; config: Config }) {
  if (!batch || batch.asins.size >= MAX_BATCH_ITEMS) {
    const asins = new Set<string>();
    const items = new Promise((resolve) => setTimeout(resolve, BATCH_WAIT_MS)).then(() => {
      if (batch === current) batch = undefined;
      return fetchItems({ asins: [...asins], config });
    });
    const current = { asins, items };
    batch = current;
  }
  batch.asins.add(asin);
  return (await batch.items).get(asin) ?? null;
}

/**
 * Creators API で Amazon.co.jp の商品名と画像の URL を取得する。
 * 設定が無い、tag が設定と違う、取得できないときは null を返し、呼び出し側は通常のリンクを表示する。
 */
export async function getAmazonMetadata({
  asin,
  tag,
}: {
  asin: string;
  tag: string;
}): Promise<AmazonMetadata | null> {
  const config = getConfig();
  if (!config || tag !== config.partnerTag || !/^[A-Z0-9]{10}$/.test(asin)) return null;

  const cached = itemCache.get(asin);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const entry = {
    expiresAt: Date.now() + ITEM_TTL_MS,
    value: loadItem({ asin, config }).catch(() => {
      entry.expiresAt = Date.now() + FAILURE_TTL_MS;
      return null;
    }),
  };
  itemCache.delete(asin);
  itemCache.set(asin, entry);
  if (itemCache.size > MAX_CACHED_ITEMS) {
    const [oldest] = itemCache.keys();
    itemCache.delete(oldest);
  }
  return entry.value;
}
