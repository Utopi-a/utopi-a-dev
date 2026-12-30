import { expect, test } from "./fixtures";
import { publish, writeArticle } from "./studio-steps";

test("service worker の登録後に開いても、ブログの応答を端末に残さない", async ({ studio }) => {
  const title = "端末に残さない題名";
  const { postId } = await writeArticle({ studio, title, body: "端末に残さない本文。" });
  const { path } = await publish({ studio });

  await studio.goto("/lab/ammo-ledger/~offline");
  await expect
    .poll(() => studio.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  await studio.goto("/blog");
  await studio.locator(`a[href="${path}"]`).click();
  await expect(studio.getByRole("heading", { name: title })).toBeVisible();
  await studio.goto("/lab/blog/manage");
  await studio.getByRole("link", { name: title }).click();
  await studio.waitForURL(`**/lab/blog/manage/${postId}`);
  await expect(studio.getByRole("heading", { name: title })).toBeVisible();
  await studio.evaluate(
    async (paths) => {
      for (const path of paths) await (await fetch(path)).text();
    },
    [path, "/blog/feed.xml", "/sitemap.xml", `/api/blog/export?post=${postId}`],
  );
  // 対照。ブログ以外のページは、同じ service worker が保存する
  await studio.goto("/about");

  const listCached = () =>
    studio.evaluate(async () => {
      const entries: { path: string; body: string }[] = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          const body = (await (await cache.match(request, { ignoreVary: true }))?.text()) ?? "";
          entries.push({ path: new URL(request.url).pathname, body });
        }
      }
      return entries;
    });
  await expect.poll(async () => (await listCached()).map(({ path }) => path)).toContain("/about");
  const cached = await listCached();
  expect(
    cached
      .map((entry) => entry.path)
      .filter((path) => /^\/(?:(?:lab|api)\/)?blog(?:\/|$)|^\/sitemap\.xml$/.test(path)),
  ).toEqual([]);
  expect(cached.filter(({ body }) => body.includes(title)).map((entry) => entry.path)).toEqual([]);
});
