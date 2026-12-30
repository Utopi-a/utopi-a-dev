import { expect, test } from "./fixtures";
import { expectSaved, openView, writeArticle, writeBody } from "./studio-steps";

test("2 つの端末で直した原稿は、後の保存が上書きせずに差分を見せる", async ({
  studio,
  openContext,
}) => {
  await writeArticle({ studio, title: "架空の競合", body: "元の本文。" });
  const storageState = await studio.context().storageState({ indexedDB: false });
  const other = await (
    await openContext({ storageState: { cookies: storageState.cookies, origins: [] } })
  ).newPage();
  await other.goto(studio.url());
  await openView({ studio: other, view: "編集" });
  const body = other.getByRole("textbox", { name: "Markdown" });
  await expect(body).toHaveValue("元の本文。");

  await writeBody({ studio, body: "先に保存した本文。" });
  await body.fill("後から書いた本文。");
  await expect(other.getByText("別の場所で更新されています")).toBeVisible();
  await expect(body).toHaveValue("後から書いた本文。");
  await studio.reload();
  await openView({ studio, view: "編集" });
  await expect(studio.getByRole("textbox", { name: "Markdown" })).toHaveValue("先に保存した本文。");

  await other.getByRole("button", { name: "差分を見て選ぶ" }).click();
  const dialog = other.getByRole("dialog", { name: "どちらの内容を残しますか" });
  await expect(dialog.getByRole("deletion")).toContainText("先に保存した本文。");
  await expect(dialog.getByRole("insertion")).toContainText("後から書いた本文。");
  await dialog.getByRole("button", { name: "自分の内容で保存" }).click();
  await expectSaved({ studio: other });
  await other.reload();
  await expect(body).toHaveValue("後から書いた本文。");
});

test("同じブラウザの 2 つのタブで直しても、保存できていない方の入力は開き直すと戻る", async ({
  studio,
}) => {
  await writeArticle({ studio, title: "架空の 2 つのタブ", body: "元の本文。" });
  const url = studio.url();
  const other = await studio.context().newPage();
  await other.goto(url);
  await openView({ studio: other, view: "編集" });
  const body = other.getByRole("textbox", { name: "Markdown" });
  await expect(body).toHaveValue("元の本文。");
  // 通信できないタブ。保存の POST だけを落とす
  await other.route("**/lab/blog/manage/**", (route) =>
    route.request().method() === "POST" ? route.abort() : route.fallback(),
  );
  await body.fill("保存できていない本文。");
  await expect(other.getByText("保存できませんでした。")).toBeVisible();

  await writeBody({ studio, body: "先に保存した本文。" });
  await other.close();

  const reopened = await studio.context().newPage();
  await reopened.goto(url);
  await openView({ studio: reopened, view: "編集" });
  await expect(reopened.getByRole("textbox", { name: "Markdown" })).toHaveValue(
    "保存できていない本文。",
  );
  await expect(reopened.getByText("別の場所で更新されています")).toBeVisible();
});
