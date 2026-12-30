import { randomUUID } from "node:crypto";
import { buildCoOwnerEmail } from "./environment";
import { createPhoto, expect, signIn, test } from "./fixtures";
import { openRail, openView, publishUpdate, writeBody } from "./studio-steps";

test("写真付きの短文を公開し、取り消すと公開側から消えて入力欄に戻る", async ({
  studio,
  visitor,
}) => {
  const text = `架空の短文 ${randomUUID()}`;
  const alt = "架空の夕焼け";
  await studio.getByRole("button", { name: "短文を書く" }).click();
  const composer = studio.getByRole("dialog", { name: "短文を書く" });
  await composer.getByRole("textbox", { name: "短文" }).fill(text);
  const choosing = studio.waitForEvent("filechooser");
  await composer.getByRole("button", { name: "写真", exact: true }).click();
  await (await choosing).setFiles(await createPhoto());
  await expect(composer.getByText("この端末に保存済み")).toBeVisible();
  await composer.getByRole("textbox", { name: "写真 1 の説明" }).fill(alt);
  await composer.getByRole("button", { name: "公開する" }).click();
  await expect(composer).toBeHidden();
  const undo = studio.getByRole("button", { name: "取り消す" });
  // 通知は指していると閉じない。公開側を確かめている間に取り消せなくなるのを防ぐ
  await undo.hover();

  await visitor.goto("/blog");
  const entry = visitor.getByRole("article").filter({ hasText: text });
  const image = entry.getByRole("img", { name: alt });
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);
  const imagePath = (await image.getAttribute("src")) as string;
  const publicPath = (await entry.getByRole("link").first().getAttribute("href")) as string;
  const slug = publicPath.replace("/blog/", "");
  const listings = ["/blog", "/blog/feed.xml", "/sitemap.xml"];
  for (const path of listings) {
    expect(await (await visitor.request.get(path)).text(), path).toContain(slug);
  }
  expect((await visitor.request.get(publicPath)).status()).toBe(200);

  await undo.click();
  await expect(studio.getByText("投稿を取り消しました")).toBeVisible();
  await expect(composer.getByRole("textbox", { name: "短文" })).toHaveValue(text);
  await expect(composer.getByRole("textbox", { name: "写真 1 の説明" })).toHaveValue(alt);
  await expect(composer.locator(`img[src="${imagePath}"]`)).toBeVisible();

  for (const path of listings) {
    const listing = await (await visitor.request.get(path)).text();
    expect(listing, path).not.toContain(slug);
    expect(listing, path).not.toContain(text);
  }
  for (const path of [publicPath, imagePath]) {
    expect((await visitor.request.get(path)).status(), path).toBe(404);
  }
  await visitor.reload();
  await expect(visitor.getByRole("heading", { name: "ブログ" })).toBeVisible();
  await expect(entry).toHaveCount(0);
});

test("公開の応答だけが届かず、直して送り直す前に取り下げられた短文は、公開に戻らず入力が残る", async ({
  studio,
  visitor,
  openContext,
}) => {
  const text = `架空の短文 ${randomUUID()}`;
  const corrected = `直した${text}`;
  await studio.getByRole("button", { name: "短文を書く" }).click();
  const composer = studio.getByRole("dialog", { name: "短文を書く" });
  const input = composer.getByRole("textbox", { name: "短文" });
  await input.fill(text);

  // サーバーには届かせ、応答だけを捨てる
  let isResponseLost = false;
  await studio.route("**/lab/blog/manage", async (route) => {
    if (isResponseLost || !route.request().postData()?.includes(text)) return route.fallback();
    isResponseLost = true;
    await route.fetch();
    await route.abort("connectionreset");
  });
  await composer.getByRole("button", { name: "公開する" }).click();
  await expect(composer.getByRole("alert")).toContainText("通信できませんでした");
  expect(isResponseLost).toBe(true);
  await visitor.goto("/blog");
  const entry = visitor.getByRole("article").filter({ hasText: text });
  await expect(entry).toBeVisible();
  const publicPath = (await entry.getByRole("link").first().getAttribute("href")) as string;

  await input.fill(corrected);

  await test.step("別の端末で取り下げる", async () => {
    const { cookies } = await studio.context().storageState();
    const other = await (await openContext({ storageState: { cookies, origins: [] } })).newPage();
    await other.goto("/lab/blog/manage");
    await other.getByRole("link", { name: text }).click();
    await expect(other.getByRole("button", { name: "公開中", exact: true })).toBeVisible();
    const rail = await openRail({ studio: other });
    await rail.getByRole("button", { name: "取り下げる" }).click();
    const dialog = other.getByRole("dialog", { name: "取り下げますか" });
    await dialog.getByRole("button", { name: "取り下げる" }).click();
    await expect(other.getByText("取り下げました", { exact: true })).toBeVisible();
  });

  await composer.getByRole("button", { name: "公開する" }).click();
  await expect(composer.getByRole("alert")).toContainText("取り下げられています");
  await expect(input).toHaveValue(corrected);
  expect((await visitor.request.get(publicPath)).status()).toBe(404);
  await visitor.goto("/blog");
  await expect(visitor.getByRole("heading", { name: "ブログ" })).toBeVisible();
  await expect(entry).toHaveCount(0);
  await studio.reload();
  await studio.getByRole("button", { name: "短文を書く" }).click();
  await expect(input).toHaveValue(corrected);
});

test("別の端末で更新を公開した短文は、先の端末で取り消しても新しい版の公開が続く", async ({
  studio,
  visitor,
  openContext,
}) => {
  const text = `架空の短文 ${randomUUID()}`;
  const updated = `更新した${text}`;
  await studio.getByRole("button", { name: "短文を書く" }).click();
  const composer = studio.getByRole("dialog", { name: "短文を書く" });
  await composer.getByRole("textbox", { name: "短文" }).fill(text);
  await composer.getByRole("button", { name: "公開する" }).click();
  const undo = studio.getByRole("button", { name: "取り消す" });
  // 通知は指していると閉じない
  await undo.hover();

  await test.step("別の端末で更新を公開する", async () => {
    const { cookies } = await studio.context().storageState();
    const other = await (await openContext({ storageState: { cookies, origins: [] } })).newPage();
    await other.goto("/lab/blog/manage");
    await other.getByRole("link", { name: text }).click();
    await openView({ studio: other, view: "編集" });
    await writeBody({ studio: other, body: updated });
    await publishUpdate({ studio: other });
  });

  await undo.click();
  await expect(studio.getByText(/取り消せませんでした.*別の画面で更新/)).toBeVisible();
  await expect(composer).toBeHidden();
  await visitor.goto("/blog");
  await expect(visitor.getByRole("article").filter({ hasText: updated })).toBeVisible();
});

test("同じブラウザで別の持ち主がログインしても、前の人の書きかけは出ない", async ({
  studio,
  owner,
  createAccount,
}, { parallelIndex }) => {
  const text = `架空の非公開の短文 ${randomUUID()}`;
  const composer = studio.getByRole("dialog", { name: "短文を書く" });
  const input = composer.getByRole("textbox", { name: "短文" });
  const openComposer = () => studio.getByRole("button", { name: "短文を書く" }).click();
  await openComposer();
  await input.fill(text);
  await expect(composer.getByText("この端末に保存済み")).toBeVisible();

  const coOwner = await createAccount({ email: buildCoOwnerEmail({ parallelIndex }) });
  for (const { account, expected } of [
    { account: coOwner, expected: "" },
    { account: owner, expected: text },
  ]) {
    await studio.keyboard.press("Escape");
    await expect(composer).toBeHidden();
    await studio.getByRole("button", { name: "ログアウト" }).click();
    await studio.waitForURL((url) => !url.pathname.startsWith("/lab/blog"));
    await signIn({ page: studio, account, next: "/lab/blog/manage" });
    await openComposer();
    await expect(input).toHaveValue(expected);
  }
});
