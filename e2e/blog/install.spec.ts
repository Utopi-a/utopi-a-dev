import type { Page } from "@playwright/test";
import sharp from "sharp";
import { appUrl } from "./environment";
import { expect, expectNoHorizontalScroll, submitSignIn, test } from "./fixtures";

type Manifest = {
  id?: string;
  name: string;
  start_url: string;
  scope: string;
  display: string;
  icons: { src: string; sizes: string; purpose: string }[];
};

async function readAppManifest({ page }: { page: Page }) {
  const session = await page.context().newCDPSession(page);
  const { url, data, errors } = await session.send("Page.getAppManifest");
  await session.detach();
  expect(errors).toEqual([]);
  return { url, manifest: JSON.parse(data ?? "") as Manifest };
}

test("ログイン前に起動したブログ投稿は、ログイン後に短文の入力を開く", async ({
  studio,
  visitor,
  owner,
}) => {
  const { manifest } = await readAppManifest({ page: studio });
  expect(manifest.start_url).toBe("/lab/blog/manage?compose=1");

  await visitor.goto(manifest.start_url);
  await visitor.waitForURL((url) => url.pathname === "/login");
  await submitSignIn({ page: visitor, account: owner });

  const input = visitor
    .getByRole("dialog", { name: "短文を書く" })
    .getByRole("textbox", { name: "短文" });
  await expect(input).toBeEditable();
  await expect(visitor).toHaveURL(manifest.start_url);
  await expectNoHorizontalScroll({ page: visitor });

  await visitor.goto(manifest.start_url);
  await expect(input).toBeEditable();
});

test("ブログ投稿は、実包帳簿とは別のアプリとしてインストールできる", async ({
  studio,
  visitor,
}) => {
  const blog = await readAppManifest({ page: studio });
  expect(blog.manifest).toMatchObject({
    id: "/lab/blog/",
    name: "ブログ投稿",
    scope: "/lab/blog/",
    display: "standalone",
  });
  await expect(studio.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute(
    "content",
    "ブログ投稿",
  );
  await expect(studio.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute(
    "content",
    "yes",
  );

  const touchIcon = await studio.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  const icons = [
    { src: touchIcon as string, sizes: "180x180" },
    ...blog.manifest.icons.map(({ src, sizes }) => ({ src, sizes })),
  ];
  expect(icons.map(({ sizes }) => sizes)).toEqual(["180x180", "192x192", "512x512", "512x512"]);
  for (const { src, sizes } of icons) {
    const response = await visitor.request.get(src);
    const { format, width, height } = await sharp(await response.body()).metadata();
    expect({ format, sizes: `${width}x${height}` }, src).toEqual({ format: "png", sizes });
  }

  await visitor.goto("/lab/ammo-ledger/~offline");
  const ammo = await readAppManifest({ page: visitor });
  expect(ammo.url).toBe(`${appUrl}/lab/ammo-ledger/manifest.webmanifest`);
  expect(ammo.manifest.name).toBe("実包管理帳簿");
  expect(ammo.manifest.start_url).toBe("/lab/ammo-ledger");
  expect(ammo.manifest.scope).toBe("/lab/ammo-ledger");
  const ammoIcons = ammo.manifest.icons.map(({ src }) => src);
  expect(blog.manifest.icons.filter(({ src }) => ammoIcons.includes(src))).toEqual([]);
});

test("ブログ投稿の登録情報は匿名で読めるが、公開側のページとログイン画面からは案内しない", async ({
  studio,
  visitor,
}) => {
  const { url } = await readAppManifest({ page: studio });
  const response = await visitor.request.get(url, { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("application/manifest+json");

  for (const path of ["/", "/blog", "/lab", "/login"]) {
    await visitor.goto(path);
    await expect(visitor.locator('link[rel="manifest"]'), path).toHaveCount(0);
  }
  // 管理画面から画面内の移動で公開側へ出たときも、案内を残さない
  await studio.getByRole("link", { name: "公開ページ" }).click();
  await studio.waitForURL("**/blog");
  await expect(studio.locator('link[rel="manifest"]')).toHaveCount(0);
});
