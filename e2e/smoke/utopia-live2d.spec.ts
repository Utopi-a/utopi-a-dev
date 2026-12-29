import { expect, test } from "@playwright/test";

test("ゆーとぴあちゃんの Live2D モデルが動き出し、表情を切り替えられる", async ({ page }) => {
  // 旧版のテクスチャだけがキャッシュに残っていても、新版のモデルと混ぜない。
  const assets: URL[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/utopia-live2d/")) assets.push(url);
  });
  await page.goto("/lab/utopia");
  await expect(page.getByRole("heading", { name: "ゆーとぴあちゃん", level: 1 })).toBeVisible();

  // 読み込み中の静止画が消え、Live2D のキャンバスが出たら描き始めている
  await expect(page.getByRole("img", { name: "ゆーとぴあちゃん" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.locator('img[src*="poster"]')).toHaveCount(0);

  const smile = page.getByRole("button", { name: "微笑み" });
  await smile.click();
  await expect
    .poll(() => assets.some((url) => url.pathname.endsWith("smile.exp3.json")))
    .toBe(true);
  const manifest = assets.find((url) => url.pathname.endsWith(".model3.json"));
  if (!manifest) throw new Error("モデルの定義を取得できません");
  const directory = new URL(".", manifest).pathname;
  expect(directory).not.toBe("/utopia-live2d/");
  expect(assets.some((url) => url.pathname.endsWith(".moc3"))).toBe(true);
  expect(assets.some((url) => url.pathname.endsWith(".webp"))).toBe(true);
  expect(assets.filter((url) => !url.pathname.startsWith(directory))).toEqual([]);
  await expect(smile).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "通常" })).toHaveAttribute("aria-pressed", "false");
});

test("Lab の一覧からゆーとぴあちゃんのページへ行き、マイクを使える", async ({ page }) => {
  await page.goto("/lab");
  await page.getByRole("link", { name: /ゆーとぴあちゃん/ }).click();
  await expect(page).toHaveURL("/lab/utopia");

  // Permissions-Policy は最初に読み込んだページのものが効き続ける。サイト内リンクで来てもマイクが止められていないこと
  const allowsMicrophone = await page.evaluate(() => {
    const policy = (
      document as Document & { featurePolicy?: { allowsFeature(name: string): boolean } }
    ).featurePolicy;
    return policy ? policy.allowsFeature("microphone") : true;
  });
  expect(allowsMicrophone).toBe(true);
});

test("モデルの読み込みに失敗しても静止画が残り、再読み込みすると動く", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await page.route("**/utopia.moc3", (route) => route.abort(), { times: 1 });
  await page.goto("/lab/utopia");
  await expect(page.getByText(/静止画で表示しています/)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('img[src*="poster"]')).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("img", { name: "ゆーとぴあちゃん" })).toBeVisible({
    timeout: 30_000,
  });
  expect(errors).toEqual([]);
});
