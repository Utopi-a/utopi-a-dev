import { expect, type Page, test } from "@playwright/test";

const publicPages = [
  { path: "/", heading: "ゆーとぴあ" },
  { path: "/about", heading: "プロフィール" },
  { path: "/work", heading: "制作物" },
  { path: "/blog", heading: "ブログ" },
  { path: "/gallery", heading: "写真" },
  { path: "/lab", heading: "実験" },
] as const;

for (const { path, heading } of publicPages) {
  test(`公開ページ ${path} が表示される`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
  });
}

async function openSiteNav({ page, isMobile }: { page: Page; isMobile: boolean }) {
  if (isMobile) await page.getByRole("button", { name: "メニューを開く" }).click();

  return page.getByRole("navigation", { name: isMobile ? "モバイル" : "メイン" });
}

test("ヘッダーから遷移すると現在地の表示も切り替わる", async ({ page, isMobile }) => {
  await page.goto("/");
  let nav = await openSiteNav({ page, isMobile });
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(0);

  for (const { label, path, heading } of [
    { label: "About", path: "/about", heading: "プロフィール" },
    { label: "Works", path: "/work", heading: "制作物" },
    { label: "Gallery", path: "/gallery", heading: "写真" },
  ]) {
    await nav.getByRole("link", { name: label }).click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();

    nav = await openSiteNav({ page, isMobile });
    await expect(nav.locator('[aria-current="page"]')).toHaveText([label]);
  }
});

test("横向きの低い画面でもメニューの末尾まで操作できる", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 320 });
  await page.goto("/about");

  const nav = await openSiteNav({ page, isMobile: true });
  const menu = page.getByRole("dialog", { name: "メニュー" });
  await expect(menu.getByRole("link", { name: "GitHub" })).toBeInViewport({ ratio: 1 });
  await expect(menu.getByRole("button", { name: "閉じる" })).toBeInViewport({ ratio: 1 });

  await nav.getByRole("link", { name: "Lab" }).click();
  await expect(page).toHaveURL("/lab");
});
