import type { Page } from "@playwright/test";
import { expect } from "./fixtures";

/** 画面が狭いと、段落の選択と目次が下のバーへ移る。 */
function hasBottomBar({ studio }: { studio: Page }) {
  return (studio.viewportSize()?.width ?? 0) < 1024;
}

type View = "プレビュー" | "変更点" | "編集";

export async function openView({ studio, view }: { studio: Page; view: View }) {
  await studio
    .getByRole("navigation", { name: "表示の切り替え" })
    .getByRole("button", { name: view, exact: true })
    .click();
}

export async function expectSaved({ studio }: { studio: Page }) {
  await expect(studio.getByText("保存済み", { exact: true })).toBeVisible();
}

export async function writeBody({ studio, body }: { studio: Page; body: string }) {
  await studio.getByRole("textbox", { name: "Markdown" }).fill(body);
  await expectSaved({ studio });
}

/** 一覧の「記事を書く」から記事を作り、編集の画面で止まる。 */
export async function writeArticle({
  studio,
  title,
  body,
}: {
  studio: Page;
  title: string;
  body: string;
}) {
  await studio.goto("/lab/blog/manage");
  await studio.getByRole("button", { name: "記事を書く" }).click();
  await studio.waitForURL(/\/lab\/blog\/manage\/[0-9a-f-]{36}/);
  await studio.getByRole("textbox", { name: "題名" }).fill(title);
  await writeBody({ studio, body });
  const postId = new URL(studio.url()).pathname.split("/").at(-1) as string;
  return { postId };
}

/** 初めての公開。公開したページの path を返す。 */
export async function publish({ studio }: { studio: Page }) {
  await studio.getByRole("button", { name: "公開", exact: true }).click();
  const dialog = studio.getByRole("dialog", { name: "公開しますか" });
  const path = await dialog.getByText(/^\/blog\/[a-z0-9-]+$/).innerText();
  await dialog.getByRole("button", { name: "公開する" }).click();
  await expect(studio.getByText("公開しました", { exact: true })).toBeVisible();
  await expect(studio.getByRole("button", { name: "公開中", exact: true })).toBeDisabled();
  return { path };
}

export async function publishUpdate({ studio }: { studio: Page }) {
  await studio.getByRole("button", { name: "更新を公開", exact: true }).click();
  const dialog = studio.getByRole("dialog", { name: "更新を公開しますか" });
  await dialog.getByRole("button", { name: "更新を公開" }).click();
  await expect(dialog).toBeHidden();
  await expect(studio.getByRole("button", { name: "公開中", exact: true })).toBeDisabled();
}

export async function addComment({
  studio,
  paragraph,
  comment,
}: {
  studio: Page;
  paragraph: string;
  comment: string;
}) {
  await openView({ studio, view: "プレビュー" });
  if (hasBottomBar({ studio })) await studio.getByRole("button", { name: "段落にメモ" }).click();
  await studio.getByRole("button", { name: `メモ: ${paragraph}` }).click();
  const dialog = studio.getByRole("dialog", { name: "段落にメモ" });
  await dialog.getByRole("textbox", { name: "メモ" }).fill(comment);
  await dialog.getByRole("button", { name: "メモを保存" }).click();
  await expect(dialog).toBeHidden();
}

export async function openRail({ studio }: { studio: Page }) {
  await openView({ studio, view: "プレビュー" });
  if (!hasBottomBar({ studio })) {
    return studio.getByRole("complementary", { name: "原稿の情報" });
  }
  await studio.getByRole("button", { name: /^目次とメモ/ }).click();
  return studio.getByRole("dialog", { name: "目次とメモ" });
}
