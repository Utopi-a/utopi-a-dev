import type { Page } from "@playwright/test";
import { appUrl } from "./environment";
import { expect, expectNoHorizontalScroll, test } from "./fixtures";
import { publish, writeArticle } from "./studio-steps";

declare global {
  interface Window {
    __shared: ShareData[];
    __cancelShare: boolean;
  }
}

/** 実際の共有シートは開かず、渡された内容だけを記録する。 */
async function stubShare({ page }: { page: Page }) {
  await page.addInitScript(() => {
    window.__shared = [];
    window.__cancelShare = false;
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data: ShareData) => {
        if (window.__cancelShare) throw new DOMException("canceled", "AbortError");
        window.__shared.push(data);
      },
    });
  });
}

async function removeShare({ page }: { page: Page }) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
  });
}

test("公開した記事のリンクを、外へ何も送らずにコピー、共有できる", async ({
  studio,
  visitor,
  openContext,
}) => {
  const title = "架空の [充電器] を *比べる*";
  await writeArticle({ studio, title, body: "本文。" });
  const { path } = await publish({ studio });
  const url = `https://www.utopi-a.dev${path}`;

  await visitor.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await stubShare({ page: visitor });
  await visitor.goto(`${path}?utm_source=example&fbclid=abc#top`);
  const status = visitor.getByRole("article").getByRole("status");
  const readClipboard = () => visitor.evaluate(() => navigator.clipboard.readText());
  await expect(visitor.getByRole("button", { name: "共有", exact: true })).toBeVisible();
  await visitor.waitForLoadState("networkidle");

  const sent: string[] = [];
  visitor.on("request", (request) => {
    if (request.method() !== "GET" || new URL(request.url()).origin !== appUrl) {
      sent.push(`${request.method()} ${request.url()}`);
    }
  });

  await visitor.getByRole("button", { name: "リンクをコピー", exact: true }).click();
  await expect(status).toHaveText("リンクをコピーしました");
  expect(await readClipboard()).toBe(url);

  await visitor.getByRole("button", { name: "Markdown でコピー", exact: true }).click();
  await expect(status).toHaveText("Markdown のリンクをコピーしました");
  expect(await readClipboard()).toBe(`[架空の \\[充電器\\] を \\*比べる\\*](${url})`);

  await visitor.getByRole("button", { name: "共有", exact: true }).click();
  await expect(status).toBeEmpty();
  expect(await visitor.evaluate(() => window.__shared)).toEqual([{ title, url }]);

  await visitor.evaluate(() => {
    window.__cancelShare = true;
  });
  await visitor.getByRole("button", { name: "共有", exact: true }).click();
  await expect(status).toBeEmpty();
  await expect(visitor.getByRole("textbox", { name: "コピーする文字" })).toHaveCount(0);
  await expectNoHorizontalScroll({ page: visitor });
  expect(sent).toEqual([]);

  await test.step("共有もコピーも使えないブラウザ", async () => {
    const limited = await (await openContext()).newPage();
    await removeShare({ page: limited });
    await limited.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    });
    await limited.goto(path);
    await limited.getByRole("button", { name: "リンクをコピー", exact: true }).click();
    const field = limited.getByRole("textbox", { name: "コピーする文字" });
    await expect(field).toHaveValue(url);
    await expect(field).toBeFocused();
    expect(
      await field.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd]),
    ).toEqual([0, url.length]);
    await expect(limited.getByRole("button", { name: "共有", exact: true })).toHaveCount(0);
    await expectNoHorizontalScroll({ page: limited });
  });
});
