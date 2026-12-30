import { expect, expectNoHorizontalScroll, test } from "./fixtures";
import { openView, publish, writeArticle } from "./studio-steps";

const longWord = "https://example.com/".padEnd(160, "abcdefghij");
const code = `const answer = 42;\nconst wide = "${"x".repeat(160)}";`;
const body = [
  "## 表とタスク",
  "",
  `| ${Array.from({ length: 12 }, (_, index) => `架空の列${index + 1}`).join(" | ")} |`,
  `|${" --- |".repeat(12)}`,
  `| ${Array.from({ length: 12 }, (_, index) => `値${index + 1}`).join(" | ")} |`,
  "",
  "- [x] 済んだこと",
  "- [ ] 残りのこと",
  "",
  "## 脚注と数式",
  "",
  "脚注のある文[^1]と、式 $a^2 + b^2$ がある。",
  "",
  `$$\n${Array.from({ length: 40 }, (_, index) => `x_{${index}}`).join(" + ")}\n$$`,
  "",
  longWord,
  "",
  `\`\`\`ts\n${code}\n\`\`\``,
  "",
  "<script>window.__blogE2e = true</script>",
  "",
  "[^1]: 脚注の中身。",
].join("\n");

test("Markdown が公開ページとプレビューで同じように表示され、横にはみ出さない", async ({
  studio,
  visitor,
}) => {
  await writeArticle({ studio, title: `架空の記法 ${"W".repeat(60)}`, body });
  await expectNoHorizontalScroll({ page: studio });
  const { path } = await publish({ studio });
  await openView({ studio, view: "プレビュー" });
  await visitor.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await visitor.goto(path);

  for (const page of [visitor, studio]) {
    const article = page.getByRole("article").first();
    await expect(article.getByRole("cell", { name: "値12" })).toHaveCount(1);
    await expect(article.getByRole("checkbox")).toHaveCount(2);
    await expect(article.getByRole("checkbox").nth(0)).toBeChecked();
    await expect(article.getByRole("checkbox").nth(1)).not.toBeChecked();
    await expect(article.locator("math")).toHaveCount(2);
    await expect(article.locator("math msup")).toHaveCount(2);
    await expect(article.getByText("<script>window.__blogE2e = true</script>")).toBeVisible();
    expect(await page.evaluate(() => "__blogE2e" in window)).toBe(false);
    await expectNoHorizontalScroll({ page });
  }

  await visitor.getByRole("button", { name: "コピー", exact: true }).click();
  await expect(visitor.getByText("コピーしました")).toBeVisible();
  expect((await visitor.evaluate(() => navigator.clipboard.readText())).trimEnd()).toBe(code);

  await visitor.getByRole("article").locator("sup a").click();
  await expect(visitor.getByText("脚注の中身。")).toBeInViewport();

  await visitor.goto("/blog");
  await expect(visitor.locator(`a[href="${path}"]`)).toBeVisible();
  await expectNoHorizontalScroll({ page: visitor });
  await studio.goto("/lab/blog/manage");
  await expect(studio.getByRole("link", { name: /架空の記法/ })).toBeVisible();
  await expectNoHorizontalScroll({ page: studio });
});
