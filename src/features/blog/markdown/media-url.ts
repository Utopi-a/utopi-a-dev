const MEDIA_ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const IMAGE_URL = new RegExp(`^/blog/media/(${MEDIA_ID})$`);
const LINKED_IMAGE_URL = new RegExp(`^/blog/media/(${MEDIA_ID})(?:/\\d+)?(?:[?#].*)?$`);

export function findImageAssetId(url: string) {
  return IMAGE_URL.exec(url)?.[1] ?? null;
}

/** 原寸や特定の幅を開くリンクも、画像を公開する対象になる。 */
export function findLinkedAssetId(url: string) {
  return LINKED_IMAGE_URL.exec(url)?.[1] ?? null;
}

/**
 * 公開してよいリンクなら、そのまま href に使える形で返す。
 * http、https、mailto、相対 path、# だけを通す。`//host` は相対 path に見えて外部へ出るので通さない。
 */
export function normalizeLinkUrl(url: string) {
  const scheme = /^([^/?#]*?):/.exec(url)?.[1];
  if (scheme !== undefined) {
    return /^(?:https?|mailto)$/i.test(scheme)
      ? scheme.toLowerCase() + url.slice(scheme.length)
      : null;
  }
  if (url.startsWith("//")) return null;
  if (url === "" || /^[/?#]/.test(url)) return url;
  // 同じ本文を一覧、記事、プレビュー、feed に出すので、置かれたページで行き先が変わらないようにする
  const { pathname, search, hash } = new URL(url, "https://site.invalid/blog/");
  return pathname + search + hash;
}

/** カードにしてよい、ログイン情報を含まない https の URL。 */
export function isCardUrl(url: string) {
  if (!URL.canParse(url)) return false;
  const { protocol, username, password } = new URL(url);
  return protocol === "https:" && !username && !password;
}

export function normalizeImageUrl(url: string) {
  if (findImageAssetId(url)) return url;
  return /^https:\/\//i.test(url) ? `https${url.slice(5)}` : null;
}
