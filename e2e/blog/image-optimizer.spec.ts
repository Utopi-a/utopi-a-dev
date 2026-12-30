import { randomUUID } from "node:crypto";
import { createPhoto, expect, test } from "./fixtures";

function optimizerPath({ src }: { src: string }) {
  return `/_next/image?${new URLSearchParams({ url: src, w: "640", q: "75" })}`;
}

test("公開中の記事の画像も画像変換の cache に入らず、取り下げ後に残らない", async ({
  studio,
  visitor,
}) => {
  const text = `架空の短文 ${randomUUID()}`;
  await studio.getByRole("button", { name: "短文を書く" }).click();
  const composer = studio.getByRole("dialog", { name: "短文を書く" });
  await composer.getByRole("textbox", { name: "短文" }).fill(text);
  const choosing = studio.waitForEvent("filechooser");
  await composer.getByRole("button", { name: "写真", exact: true }).click();
  await (await choosing).setFiles(await createPhoto());
  await expect(composer.getByText("この端末に保存済み")).toBeVisible();
  await composer.getByRole("button", { name: "公開する" }).click();
  await expect(composer).toBeHidden();

  await visitor.goto("/blog");
  const entry = visitor.getByRole("article").filter({ hasText: text });
  const src = (await entry.locator('img[src^="/blog/media/"]').getAttribute("src")) as string;
  expect((await visitor.request.get(src)).status()).toBe(200);
  for (const variant of [
    src,
    src.replace("/blog/", "/%62log/"),
    src.replace("/blog/", "/x/../blog/"),
    `/utopia-live2d/..${src}`,
    `/utopia-live2d/%2e%2e${src}`,
    `/utopia-live2d/..%2f..${src}`,
  ]) {
    const response = await visitor.request.get(optimizerPath({ src: variant }));
    expect(response.status(), variant).toBe(400);
  }
});

test("サイト内の既存の画像は、これまでどおり縮小して配る", async ({ visitor }) => {
  for (const { path, name } of [
    { path: "/", name: "utopia-avatar.webp" },
    { path: "/lab/utopia", name: "poster.webp" },
  ]) {
    const html = await (await visitor.request.get(path)).text();
    const optimized = [...html.matchAll(/\/_next\/image\?[^"\s,]+/g)]
      .map(([url]) => url.replaceAll("&amp;", "&"))
      .find((url) => decodeURIComponent(url).includes(name));
    expect(optimized, path).toBeDefined();
    const response = await visitor.request.get(optimized as string);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["content-type"], path).toMatch(/^image\//);
  }
});
