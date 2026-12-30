import { describe, expect, it } from "vitest";
import { isBlogPath, removeBlogResponses } from "./blog-responses";

const origin = "https://utopi-a.dev";

describe("isBlogPath", () => {
  it.each([
    "/blog",
    "/blog/hello",
    "/blog/feed.xml",
    "/blog/media/0b0e/640",
    "/api/blog/assets",
    "/lab/blog/manage",
    "/sitemap.xml",
  ])("%s は保存しない", (pathname) => {
    expect(isBlogPath({ pathname })).toBe(true);
  });

  it.each([
    "/",
    "/blogger",
    "/lab/ammo-ledger",
    "/lab/ammo-ledger/~offline",
    "/api/ammo-ledger/workspace",
    "/work/blog",
  ])("%s は対象にしない", (pathname) => {
    expect(isBlogPath({ pathname })).toBe(false);
  });
});

/** ブラウザの CacheStorage の代わり。名前ごとに URL の一覧を持つ。 */
function createCacheStorage(stored: Record<string, string[]>) {
  const caches = {
    keys: async () => Object.keys(stored),
    open: async (name: string) => ({
      keys: async () => stored[name].map((url) => new Request(url)),
      delete: async (request: Request) => {
        stored[name] = stored[name].filter((url) => url !== request.url);
        return true;
      },
    }),
  };
  return caches as unknown as CacheStorage;
}

describe("removeBlogResponses", () => {
  it("どの cache からもブログの応答だけを消し、帳簿と別サイトの応答は残す", async () => {
    const stored = {
      others: [`${origin}/blog/withdrawn`, `${origin}/work`],
      "pages-rsc": [`${origin}/lab/blog/manage?_rsc=1`, `${origin}/lab/ammo-ledger?_rsc=1`],
      "static-data-assets": [`${origin}/sitemap.xml`, `${origin}/blog/feed.xml`],
      "serwist-precache": [`${origin}/lab/ammo-ledger/~offline?__WB_REVISION__=1`],
      "cross-origin": ["https://example.com/blog/post"],
    };

    await removeBlogResponses({ caches: createCacheStorage(stored), origin });

    expect(stored).toEqual({
      others: [`${origin}/work`],
      "pages-rsc": [`${origin}/lab/ammo-ledger?_rsc=1`],
      "static-data-assets": [],
      "serwist-precache": [`${origin}/lab/ammo-ledger/~offline?__WB_REVISION__=1`],
      "cross-origin": ["https://example.com/blog/post"],
    });
  });
});
