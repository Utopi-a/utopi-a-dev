import type { Locator } from "@playwright/test";
import { expect, expectNoHorizontalScroll, test } from "./fixtures";
import { expectSaved, openView, publish, writeArticle } from "./studio-steps";

async function select(field: Locator, text: string) {
  await field.focus();
  await field.evaluate((element: HTMLTextAreaElement, word) => {
    const start = element.value.indexOf(word);
    if (start < 0) throw new Error("選ぶ文字がありません");
    element.setSelectionRange(start, start + word.length);
  }, text);
}

test("選択した文の脚注をまとめて取り消し、再利用して公開する", async ({ studio, visitor }) => {
  const body = "記録を残す。\n\nもう一度読む。";
  await writeArticle({ studio, title: "架空の脚注テスト", body });
  const field = studio.getByRole("textbox", { name: "Markdown" });
  const note = studio.getByRole("button", { name: "脚注", exact: true });
  await select(field, "記録");
  await note.click();
  const dialog = studio.getByRole("dialog", { name: "脚注を入れる" });
  await expect(dialog.getByRole("button", { name: "脚注を挿入" })).toBeDisabled();
  await dialog.getByRole("textbox", { name: "注記" }).fill("試験用の出典");
  await dialog.getByRole("button", { name: "脚注を挿入" }).click();
  const first = "記録[^1]を残す。\n\nもう一度読む。\n\n[^1]: 試験用の出典";
  await expect(field).toHaveValue(first);
  await expect(field).toBeFocused();
  await studio.keyboard.press("ControlOrMeta+z");
  await expect(field).toHaveValue(body);
  await studio.keyboard.press("ControlOrMeta+Shift+z");
  await expect(field).toHaveValue(first);
  await select(field, "もう一度");
  await note.click();
  await dialog.getByRole("button", { name: /試験用の出典/ }).click();
  const repeated = first.replace("もう一度", "もう一度[^1]");
  await expect(field).toHaveValue(repeated);
  await expectSaved({ studio });
  await studio.reload();
  await expect(field).toHaveValue(repeated);
  await openView({ studio, view: "プレビュー" });
  await expect(studio.locator("[data-footnote-ref]")).toHaveCount(2);
  const { path } = await publish({ studio });
  await visitor.goto(path);
  const refs = visitor.locator("[data-footnote-ref]");
  await expect(refs).toHaveCount(2);
  await refs.last().click();
  await expect(visitor.locator("li:target")).toContainText("試験用の出典");
  const back = visitor.getByRole("link", { name: "本文の脚注 1 の 2 か所目 へ戻る", exact: true });
  await expect(back).toHaveText("↩\ufe0e2");
  await back.click();
  await expect(visitor.locator("[data-footnote-ref]:target")).toHaveCount(1);
  expect(await refs.last().evaluate((node) => node.matches(":target"))).toBe(true);
});

test("320px で太字と表を挿入し、リストを続けてから終了する", async ({ studio }) => {
  await studio.setViewportSize({ width: 320, height: 690 });
  await studio.emulateMedia({ colorScheme: "dark" });
  await writeArticle({ studio, title: "表のテスト", body: "例\n\n色\t個数\n赤\t2" });
  const field = studio.getByRole("textbox", { name: "Markdown" });
  await select(field, "例");
  await studio.getByRole("button", { name: "太字", exact: true }).click();
  await expect(field).toHaveValue("**例**\n\n色\t個数\n赤\t2");
  await select(field, "色\t個数\n赤\t2");
  await studio.getByRole("button", { name: "書式", exact: true }).click();
  const menu = studio.getByRole("dialog", { name: "Markdown の書式" });
  await expectNoHorizontalScroll({ page: studio });
  await menu.getByRole("button", { name: "表", exact: true }).click();
  await expect(studio.getByLabel("列数")).toHaveValue("2");
  await expect(studio.getByLabel("本文の行数")).toHaveValue("1");
  await studio.getByLabel("列数").fill("1");
  await expect(studio.getByRole("button", { name: "表を挿入" })).toBeDisabled();
  await studio.getByLabel("列数").fill("2");
  await studio.getByLabel("本文の行数").fill("1");
  await studio.getByRole("button", { name: "表を挿入" }).click();
  await expect(field).toHaveValue("**例**\n\n| 色 | 個数 |\n| --- | --- |\n| 赤 | 2 |\n");
  await expectNoHorizontalScroll({ page: studio });
  await field.fill("$$\n- x");
  await field.press("Enter");
  await expect(field).toHaveValue("$$\n- x\n");
  await field.fill("- [x] 完了");
  await field.press("Enter");
  await expect(field).toHaveValue("- [x] 完了\n- [ ] ");
  await field.press("Enter");
  await expect(field).toHaveValue("- [x] 完了\n");
});

test("短文では脚注や書式の入力を確定しても送信しない", async ({ studio }) => {
  await studio.getByRole("button", { name: "短文を書く" }).click();
  const field = studio.getByRole("textbox", { name: "短文" });
  await field.fill("短いメモ");
  await select(field, "短い");
  await field.press("ControlOrMeta+b");
  await expect(field).toHaveValue("**短い**メモ");
  await select(field, "メモ");
  await studio.getByRole("button", { name: "脚注", exact: true }).click();
  const input = studio.getByRole("textbox", { name: "注記" });
  await input.fill("補足");
  await input.press("ControlOrMeta+Enter");
  await studio.getByRole("button", { name: "脚注を挿入" }).click();
  await expect(field).toHaveValue("**短い**メモ[^1]\n\n[^1]: 補足");
  await expect(studio.getByRole("button", { name: "公開する" })).toBeVisible();
  await expectNoHorizontalScroll({ page: studio });
});

test("別の原稿で使ったタグを選んで保存できる", async ({ studio }) => {
  await writeArticle({ studio, title: "過去の原稿", body: "内容" });
  const field = studio.getByLabel("タグ", { exact: true });
  await field.fill("キーボード");
  await expectSaved({ studio });
  await writeArticle({ studio, title: "次の原稿", body: "内容" });
  await field.fill("きー");
  await studio.getByRole("option", { name: "キーボード" }).click();
  await expectSaved({ studio });
  await studio.reload();
  await expect(field).toHaveValue("キーボード");
});
