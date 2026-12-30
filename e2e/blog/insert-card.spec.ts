import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { createPhoto, expect, expectNoHorizontalScroll, test } from "./fixtures";
import { expectSaved, openView, publish, writeArticle } from "./studio-steps";

const markdownField = ({ studio }: { studio: Page }) =>
  studio.getByRole("textbox", { name: "Markdown" });

async function openCardDialog({ studio, selected }: { studio: Page; selected?: string }) {
  if (selected) {
    await markdownField({ studio }).evaluate((element: HTMLTextAreaElement, text) => {
      const start = element.value.indexOf(text);
      element.setSelectionRange(start, start + text.length);
    }, selected);
  }
  await studio.getByRole("button", { name: "カード", exact: true }).click();
  return studio.getByRole("dialog", { name: "カードを入れる" });
}

test("選んだ文字からカードを入れ、取り消しと自動保存が続けて使える", async ({ studio }) => {
  const url = "https://shop.example.com/item?id=1&color=red#spec";
  const body = "使った感想。\n架空の充電器";
  await writeArticle({ studio, title: `架空のカードの記事 ${randomUUID()}`, body });

  const dialog = await openCardDialog({ studio, selected: "架空の充電器" });
  await expect(dialog.getByLabel("題名（任意）")).toHaveValue("架空の充電器");
  await dialog.getByLabel("題名（任意）").fill("架空の充電器 [65W]");
  await dialog.getByLabel("URL").fill(url);
  await dialog.getByRole("checkbox", { name: "広告リンク" }).check();
  await dialog.getByRole("button", { name: "入れる" }).click();

  const withCard = `使った感想。\n\n::ad[架空の充電器 \\[65W\\]](<${url}>)\n`;
  await expect(markdownField({ studio })).toBeFocused();
  await expect(markdownField({ studio })).toHaveValue(withCard);
  await studio.keyboard.press("ControlOrMeta+z");
  await expect(markdownField({ studio })).toHaveValue(body);
  await studio.keyboard.press("ControlOrMeta+Shift+z");
  await expect(markdownField({ studio })).toHaveValue(withCard);

  await expectSaved({ studio });
  await studio.reload();
  await expect(markdownField({ studio })).toHaveValue(withCard);
});

test("幅 320px の暗い画面で、選んだ URL だけを Enter で段落にする", async ({ studio }) => {
  const url = "https://www.youtube.com/watch?v=aaaaaaaaaaa&t=10s";
  await writeArticle({
    studio,
    title: `架空の動画の記事 ${randomUUID()}`,
    body: `動画 ${url} の感想`,
  });
  await studio.emulateMedia({ colorScheme: "dark" });
  await studio.setViewportSize({ width: 320, height: 640 });
  await expectNoHorizontalScroll({ page: studio });

  const dialog = await openCardDialog({ studio, selected: url });
  await expect(dialog.getByLabel("URL")).toHaveValue(url);
  await expect(dialog.getByRole("button", { name: "入れる" })).toBeInViewport({ ratio: 1 });
  await expectNoHorizontalScroll({ page: studio });
  await dialog.getByLabel("URL").press("Enter");

  await expect(dialog).toBeHidden();
  await expect(markdownField({ studio })).toHaveValue(`動画 \n\n${url}\n\n の感想`);
  await expectSaved({ studio });
});

test("Amazon の共有文に自分の写真を添えて商品登録なしで公開する", async ({ studio, visitor }) => {
  const url = "https://www.amazon.co.jp/dp/B0EXAMPLE1";
  const title = "持ち歩き用の傘 [軽量]";
  await writeArticle({ studio, title: `写真つきカード ${randomUUID()}`, body: "散歩の道具" });
  const dialog = await openCardDialog({ studio });
  await dialog.getByLabel("URL").evaluate((input, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    input.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, `${title}\n${url}`);
  await expect(dialog.getByLabel("URL")).toHaveValue(url);
  await expect(dialog.getByLabel("題名（任意）")).toHaveValue(title);
  await dialog.locator("input[type=file]").setInputFiles(await createPhoto());
  await dialog.getByRole("button", { name: "入れる" }).click();
  await expectSaved({ studio });
  await openView({ studio, view: "プレビュー" });
  const preview = studio
    .getByRole("article")
    .first()
    .getByRole("link", { name: /持ち歩き用の傘/ });
  await expect(preview).toHaveAttribute("href", url);
  await expect(preview.locator("img")).toBeVisible();
  const src = await preview.locator("img").getAttribute("src");
  if (!src) throw new Error("カードに写真がありません");
  expect(src).toMatch(/^\/blog\/media\//);
  expect((await visitor.request.get(src)).status()).toBe(404);
  await openView({ studio, view: "編集" });
  const { path } = await publish({ studio });
  await visitor.goto(path);
  const card = visitor
    .getByRole("article")
    .first()
    .getByRole("link", { name: /持ち歩き用の傘/ });
  await expect(card).toHaveAttribute("href", url);
  await expect(card).toContainText(title);
  await expect(card.locator("img")).toHaveAttribute("src", src);
  expect((await visitor.request.get(src)).status()).toBe(200);
  await expectNoHorizontalScroll({ page: visitor });
});
