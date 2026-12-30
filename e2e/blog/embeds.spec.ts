import { randomUUID } from "node:crypto";
import { expect, expectNoHorizontalScroll, test } from "./fixtures";
import { openView, publish, writeArticle } from "./studio-steps";

const video = "https://youtu.be/AbcD1234_-Z?t=1m30s";
const player = "https://www.youtube-nocookie.com/embed/AbcD1234_-Z?start=90";

test("URL だけで動画と商品を表示し、下書きでは表示を選ぶまで動画を読み込まない", async ({
  studio,
  visitor,
}) => {
  const amazon = "https://www.amazon.co.jp/折りたたみ-傘/dp/B0EXAMPLE1";
  const body = [
    "雨の日の持ち物",
    video,
    amazon,
    "::card[持ち物リスト](<https://example.org/list>)",
    "文中の[参考動画](https://youtu.be/XyzD1234_-Z)はリンクのままです。",
    "`https://youtu.be/Code1234_-Z`",
  ].join("\n\n");

  const frames: string[] = [];
  studio.on("request", (request) => {
    if (request.url().startsWith("https://www.youtube-nocookie.com/")) frames.push(request.url());
  });
  await writeArticle({ studio, title: "雨の日の支度", body });
  await openView({ studio, view: "プレビュー" });
  const preview = studio.getByRole("article").first();
  const show = preview.getByRole("button", { name: "YouTube の動画を表示", exact: true });
  await expect(show).toBeVisible();
  expect(frames).toEqual([]);
  await show.click();
  await expect(preview.locator("iframe")).toHaveAttribute("src", player);
  await openView({ studio, view: "編集" });
  const { path } = await publish({ studio });
  await visitor.goto(path);
  const article = visitor.getByRole("article").first();
  await expect(article.locator("iframe")).toHaveCount(1);
  await expect(article.locator("iframe")).toHaveAttribute("src", player);
  await expect(article.getByRole("link", { name: /YouTube/ })).toHaveAttribute("href", video);
  await expect(article.getByRole("link", { name: /折りたたみ 傘/ })).toHaveAttribute(
    "href",
    new URL(amazon).href,
  );
  await expect(article.getByRole("link", { name: /持ち物リスト/ })).toHaveAttribute(
    "href",
    "https://example.org/list",
  );
  await expect(article.getByRole("link", { name: "参考動画" })).toHaveAttribute(
    "href",
    "https://youtu.be/XyzD1234_-Z",
  );
  await expect(article.locator("code")).toHaveText("https://youtu.be/Code1234_-Z");
  await expectNoHorizontalScroll({ page: visitor });
});

test("短文中の楽曲と投稿を一覧に埋め込み、無効な広告は配信しない", async ({ studio, visitor }) => {
  const text = `最近のおすすめ ${randomUUID()}`;
  const tracking = "https://amzn.to/UNPUBLISHED";
  const body = [
    text,
    "https://open.spotify.com/track/0123456789abcdefghijkl",
    "https://x.com/example/status/1234567890123456789",
    tracking,
  ].join("\n");
  await studio.getByRole("button", { name: "短文を書く" }).click();
  const dialog = studio.getByRole("dialog", { name: "短文を書く" });
  await dialog.getByRole("textbox", { name: "短文" }).fill(body);
  await dialog.getByRole("button", { name: "公開する" }).click();
  await expect(dialog).toBeHidden();
  await visitor.goto("/blog");
  const entry = visitor.getByRole("article").filter({ hasText: text });
  await expect(
    entry.locator('iframe[src^="https://open.spotify.com/embed/track/0123456789abcdefghijkl"]'),
  ).toHaveCount(1);
  await expect(entry.locator('iframe[src^="https://platform.twitter.com/"]')).toHaveCount(1);
  await expect(entry.locator("iframe")).toHaveCount(2);
  await expect(entry.locator('a[href*="amzn.to"]')).toHaveCount(0);
  await expectNoHorizontalScroll({ page: visitor });
  const feed = await visitor.request.get("/blog/feed.xml");
  expect(feed.status()).toBe(200);
  const rss = await feed.text();
  expect(rss).toContain(text);
  expect(rss).not.toContain(tracking);
});
