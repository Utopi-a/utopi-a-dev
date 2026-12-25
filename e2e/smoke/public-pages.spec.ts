import { expect, test } from "@playwright/test";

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

test("ヘッダーから About へ遷移できる", async ({ page, isMobile }) => {
  await page.goto("/");

  if (isMobile) {
    await page.getByRole("button", { name: "メニューを開く" }).click();
    await page
      .getByRole("navigation", { name: "モバイル" })
      .getByRole("link", { name: "About" })
      .click();
  } else {
    await page
      .getByRole("navigation", { name: "メイン" })
      .getByRole("link", { name: "About" })
      .click();
  }

  await expect(page).toHaveURL("/about");
  await expect(page.getByRole("heading", { name: "プロフィール", level: 1 })).toBeVisible();
});

test("ホームの名前は表記を切り替えても「ゆーとぴあ」と読み上げられる", async ({ page }) => {
  await page.goto("/");
  const name = page.getByRole("heading", { name: "ゆーとぴあ", level: 1 });

  await page.getByRole("button", { name: "カタカナで表示" }).click();
  await expect(name).toHaveText("ユートピア");

  await name.getByRole("button").click();
  await expect(name).toHaveText("utopi-a");
});

test("ホームの Live2D は「動かす」を押すまで読み込まれない", async ({ page }) => {
  const modelRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith(".moc3")) {
      modelRequests.push(request.url());
    }
  });
  await page.goto("/", { waitUntil: "networkidle" });
  const portrait = page.getByRole("region", { name: "ゆーとぴあちゃん" });
  await expect(portrait.getByRole("img", { name: "ゆーとぴあちゃん" })).toBeVisible();
  expect(modelRequests).toHaveLength(0);

  await portrait.getByRole("button", { name: "動かす" }).click();
  await expect(portrait.locator("canvas")).toBeVisible({ timeout: 30_000 });
  expect(modelRequests.length).toBeGreaterThan(0);

  await portrait.getByRole("button", { name: "止める" }).click();
  await expect(portrait.locator("canvas")).toHaveCount(0);
});

test("ホームから制作物・実験・プロフィールへ進める", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "ログインして帳簿を開く" })).toHaveAttribute(
    "href",
    "/lab/ammo-ledger",
  );
  await expect(
    main.getByRole("link", { name: "生物学類21生向け卒業要件チェッカー" }),
  ).toBeVisible();
  await expect(main.getByRole("link", { name: "チャットを開く" })).toHaveAttribute(
    "href",
    "/lab/local-llm",
  );

  await main.getByRole("link", { name: "経歴とスキルを見る" }).click();
  await expect(page).toHaveURL("/about");
});
