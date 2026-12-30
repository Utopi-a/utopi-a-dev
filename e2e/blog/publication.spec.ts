import { expect, test } from "./fixtures";
import {
  openRail,
  openView,
  publish,
  publishUpdate,
  writeArticle,
  writeBody,
} from "./studio-steps";

test("公開側は更新を公開するまで変わらず、過去の版に戻せて、取り下げると 404 になる", async ({
  studio,
  visitor,
}) => {
  const first = "最初に公開した本文。";
  const second = "書き直した本文。";
  await writeArticle({ studio, title: "架空の版の記事", body: first });
  const { path } = await publish({ studio });
  await visitor.goto(path);
  await expect(visitor.getByText(first)).toBeVisible();

  await openView({ studio, view: "編集" });
  await writeBody({ studio, body: second });
  await visitor.reload();
  await expect(visitor.getByText(first)).toBeVisible();
  await expect(visitor.getByText(second)).toHaveCount(0);

  await publishUpdate({ studio });
  await visitor.reload();
  await expect(visitor.getByText(second)).toBeVisible();
  await expect(visitor.getByText(first)).toHaveCount(0);

  await test.step("過去の版に戻す", async () => {
    await openView({ studio, view: "変更点" });
    const past = studio.getByRole("navigation", { name: "比べる版" }).getByRole("button");
    const changes = studio.getByRole("region", { name: "変更点" });
    // 版は新しい順に並ぶ。先頭は「公開中の版」、次が 1 つ前の版
    await past.nth(1).click();
    await expect(changes.getByRole("deletion")).toContainText(first);
    await expect(changes.getByRole("insertion")).toContainText(second);
    await changes.getByRole("button", { name: "この版に戻す" }).click();
    await expect(studio.getByText("選んだ版に戻しました")).toBeVisible();
    await visitor.reload();
    await expect(visitor.getByText(second)).toBeVisible();
    await publishUpdate({ studio });
    await visitor.reload();
    await expect(visitor.getByText(first)).toBeVisible();
    await expect(visitor.getByText(second)).toHaveCount(0);
  });

  await test.step("取り下げる", async () => {
    const rail = await openRail({ studio });
    await rail.getByRole("button", { name: "取り下げる" }).click();
    const dialog = studio.getByRole("dialog", { name: "取り下げますか" });
    await dialog.getByRole("button", { name: "取り下げる" }).click();
    await expect(studio.getByText("取り下げました", { exact: true })).toBeVisible();
    expect((await visitor.goto(path))?.status()).toBe(404);
    await expect(visitor.getByText(first)).toHaveCount(0);
    await visitor.goto("/blog");
    await expect(visitor.getByRole("heading", { name: "ブログ" })).toBeVisible();
    await expect(visitor.locator(`a[href="${path}"]`)).toHaveCount(0);
  });
});
