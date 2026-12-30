/** 取り下げた記事や下書きを端末に残さないため、保存せず毎回取りに行く path。 */
export function isBlogPath({ pathname }: { pathname: string }) {
  return (
    pathname === "/sitemap.xml" ||
    ["/blog", "/api/blog", "/lab/blog"].some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
  );
}

/** 以前の版の service worker が保存したブログの応答だけを消す。同じ cache にある帳簿などは残す。 */
export async function removeBlogResponses({
  caches,
  origin,
}: {
  caches: CacheStorage;
  origin: string;
}) {
  for (const name of await caches.keys()) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      const url = new URL(request.url);
      if (url.origin === origin && isBlogPath({ pathname: url.pathname })) {
        await cache.delete(request, { ignoreVary: true });
      }
    }
  }
}
