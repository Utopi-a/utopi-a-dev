import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { openRail, openView, publish, writeArticle, writeBody } from "./studio-steps";

async function openDeleteConfirm({ studio }: { studio: Page }) {
  await studio.getByRole("button", { name: "原稿を削除" }).click();
  const dialog = studio.getByRole("dialog", { name: "原稿を完全に削除しますか" });
  await expect(dialog).toContainText("元には戻せません");
  return dialog;
}

async function expectDeleted({ studio, postId }: { studio: Page; postId: string }) {
  await studio.waitForURL((url) => url.pathname === "/lab/blog/manage");
  await expect(studio.getByRole("heading", { name: "ブログ管理" })).toBeVisible();
  await expect(studio.locator(`a[href="/lab/blog/manage/${postId}"]`)).toHaveCount(0);
}

test("下書きを編集の画面から削除すると、一覧から消える", async ({ studio, sql }) => {
  const { postId } = await writeArticle({ studio, title: "架空の下書き", body: "消す本文。" });
  const dialog = await openDeleteConfirm({ studio });
  await dialog.getByRole("button", { name: "戻る" }).click();
  await expect(dialog).toBeHidden();
  expect(await sql`select id from blog_post where id = ${postId}`).toHaveLength(1);

  await openDeleteConfirm({ studio });
  await dialog.getByRole("button", { name: "完全に削除" }).click();
  await expectDeleted({ studio, postId });
  expect(await sql`select id from blog_post where id = ${postId}`).toHaveLength(0);
  expect(await sql`select id from blog_revision where post_id = ${postId}`).toHaveLength(0);
});

test("公開中の原稿は、取り下げてから削除できる", async ({ studio, visitor }) => {
  const { postId } = await writeArticle({
    studio,
    title: "架空の公開記事",
    body: "公開した本文。",
  });
  const { path } = await publish({ studio });
  expect((await visitor.goto(path))?.status()).toBe(200);

  const rail = await openRail({ studio });
  await rail.getByRole("button", { name: "原稿を削除" }).click();
  const first = studio.getByRole("dialog", { name: "先に取り下げてください" });
  await expect(first).toBeVisible();
  expect((await visitor.goto(path))?.status()).toBe(200);
  await first.getByRole("button", { name: "取り下げて次へ" }).click();

  const confirm = studio.getByRole("dialog", { name: "原稿を完全に削除しますか" });
  await expect(confirm).toBeVisible();
  expect((await visitor.goto(path))?.status()).toBe(404);

  await test.step("取り下げただけの原稿は残り、後からでも削除できる", async () => {
    await confirm.getByRole("button", { name: "戻る" }).click();
    await studio.reload();
    await openView({ studio, view: "編集" });
    await expect(studio.getByRole("textbox", { name: "Markdown" })).toHaveValue("公開した本文。");
    await openDeleteConfirm({ studio });
    await confirm.getByRole("button", { name: "完全に削除" }).click();
    await expectDeleted({ studio, postId });
  });

  expect((await visitor.goto(path))?.status()).toBe(404);
  await visitor.goto("/blog");
  await expect(visitor.getByRole("heading", { name: "ブログ" })).toBeVisible();
  await expect(visitor.locator(`a[href="${path}"]`)).toHaveCount(0);
});

test("確認中に別の端末で直された原稿は、取り下げも削除もせずに読み直す", async ({
  studio,
  visitor,
  openContext,
}) => {
  await writeArticle({ studio, title: "架空の同時編集", body: "元の本文。" });
  const { cookies } = await studio.context().storageState();
  const other = await (await openContext({ storageState: { cookies, origins: [] } })).newPage();
  await other.goto(studio.url());
  await openView({ studio: other, view: "編集" });
  const body = studio.getByRole("textbox", { name: "Markdown" });
  const reloaded = studio.getByText(/^原稿が更新されたため/);

  await test.step("削除", async () => {
    const dialog = await openDeleteConfirm({ studio });
    await writeBody({ studio: other, body: "別の端末で直した本文。" });
    await dialog.getByRole("button", { name: "完全に削除" }).click();
    await expect(reloaded).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(body).toHaveValue("別の端末で直した本文。");
  });

  await test.step("取り下げ", async () => {
    const { path } = await publish({ studio });
    const rail = await openRail({ studio });
    await rail.getByRole("button", { name: "取り下げる" }).click();
    const dialog = studio.getByRole("dialog", { name: "取り下げますか" });
    await expect(dialog).toBeVisible();
    await writeBody({ studio: other, body: "公開後にもう一度直した本文。" });
    await dialog.getByRole("button", { name: "取り下げる" }).click();
    await expect(dialog).toBeHidden();
    await openView({ studio, view: "編集" });
    await expect(body).toHaveValue("公開後にもう一度直した本文。");
    expect((await visitor.goto(path))?.status()).toBe(200);
  });
});

test("確認中に別の端末で公開された原稿は、内容が同じでも削除しない", async ({
  studio,
  visitor,
  openContext,
}) => {
  await writeArticle({ studio, title: "架空の同時公開", body: "公開する本文。" });
  const { cookies } = await studio.context().storageState();
  const other = await (await openContext({ storageState: { cookies, origins: [] } })).newPage();
  await other.goto(studio.url());

  const dialog = await openDeleteConfirm({ studio });
  const { path } = await publish({ studio: other });
  const response = studio.waitForResponse(
    (candidate) =>
      candidate.request().method() === "POST" &&
      Boolean(candidate.request().postData()?.includes("expectedPublished")),
  );
  await dialog.getByRole("button", { name: "完全に削除" }).click();
  await (await response).finished();
  expect((await visitor.goto(path))?.status()).toBe(200);
  await studio.reload();
  await expect(studio.getByRole("button", { name: "公開中", exact: true })).toBeVisible();
});
