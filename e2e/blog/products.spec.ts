import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, expectNoHorizontalScroll, test } from "./fixtures";
import { expectSaved, openView, publish, writeArticle } from "./studio-steps";

async function openProductLink({ page, name }: { page: Page; name: string }) {
  const opening = page.waitForEvent("popup");
  await page.getByRole("link", { name }).click();
  const popup = await opening;
  await expect(popup).toHaveTitle("外部のページ");
  await popup.close();
}

test("商品のクリックは公開ページだけで数え、広告が無効なら広告リンクを出さない", async ({
  studio,
  visitor,
}) => {
  const id = `blog-e2e-${randomUUID()}`;
  const name = `架空の充電器 ${id}`;
  const affiliateUrl = `https://affiliate.example.com/${id}`;
  await studio.goto("/lab/blog/products");
  await studio.getByRole("button", { name: "商品を追加" }).click();
  const form = studio.getByRole("dialog", { name: "商品を追加" });
  await form.getByLabel("商品名").fill(name);
  await form.getByLabel("ID（登録後は変更不可）").fill(id);
  await form.getByLabel("リンク 1 の提供元").fill("公式");
  await form.getByLabel("リンク 1 の URL").fill("https://official.example.com/charger");
  await form.getByRole("button", { name: "リンクを追加" }).click();
  await form.getByLabel("リンク 2 の提供元").fill("架空モール");
  await form.getByLabel("リンク 2 の URL").fill(affiliateUrl);
  await form.getByRole("checkbox", { name: "広告リンク" }).nth(1).check();
  await form.getByRole("button", { name: "保存", exact: true }).click();
  await expect(form).toBeHidden();
  await expect(studio.getByRole("heading", { name, exact: true })).toBeVisible();

  const { postId } = await writeArticle({
    studio,
    title: `架空の商品の記事 ${id}`,
    body: "商品を使った感想。",
  });
  await studio.getByRole("button", { name: "商品", exact: true }).click();
  await studio.getByRole("dialog", { name: "商品を入れる" }).getByText(name).click();
  await expect(studio.getByRole("textbox", { name: "Markdown" })).toHaveValue(
    new RegExp(`::product\\[${id}\\]`),
  );
  await expectSaved({ studio });
  const { path } = await publish({ studio });

  const linkName = `公式で「${name}」を見る`;
  await visitor.goto(path);
  await openProductLink({ page: visitor, name: linkName });
  await expectNoHorizontalScroll({ page: visitor });
  for (const rsc of [false, true]) {
    const response = await (
      await visitor.request.get(path, { headers: rsc ? { rsc: "1" } : {} })
    ).text();
    expect(response).toContain("https://official.example.com/charger");
    expect(response).not.toContain(affiliateUrl);
    expect(response).not.toContain("広告リンク");
  }

  const expectClicks = async ({ count }: { count: number }) => {
    await studio.goto("/lab/blog/products");
    const row = studio.getByRole("row").filter({ hasText: `架空の商品の記事 ${id}` });
    await expect(row.getByRole("cell").last()).toHaveText(String(count));
  };
  await expect(() => expectClicks({ count: 1 })).toPass();

  const clickRequests: string[] = [];
  studio.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/blog/click") clickRequests.push(request.url());
  });
  await studio.goto(`/lab/blog/manage/${postId}`);
  await openView({ studio, view: "プレビュー" });
  await openProductLink({ page: studio, name: linkName });
  expect(clickRequests).toEqual([]);
  await expectClicks({ count: 1 });
});
