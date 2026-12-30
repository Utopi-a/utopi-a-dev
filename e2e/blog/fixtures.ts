import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { type BrowserContext, test as base, expect, type Page } from "@playwright/test";
import postgres, { type Sql } from "postgres";
import sharp from "sharp";
import { appUrl, buildOwnerEmail, databaseUrl } from "./environment";

type Account = { userId: string; email: string; password: string };

type BlogFixtures = {
  sql: Sql;
  /** 端末ごとに別の context を開く。閉じるのは fixture が受け持つ。 */
  openContext: (options?: {
    storageState?: Awaited<ReturnType<BrowserContext["storageState"]>>;
  }) => Promise<BrowserContext>;
  createAccount: (options: { email: string }) => Promise<Account>;
  owner: Account;
  /** 持ち主がログインし、ブログ管理を開いた画面 */
  studio: Page;
  /** ログインしていない人の画面 */
  visitor: Page;
};

export async function submitSignIn({ page, account }: { page: Page; account: Account }) {
  await page.getByLabel("メールアドレス", { exact: true }).fill(account.email);
  await page.getByLabel("パスワード", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "ログイン", exact: true }).click();
}

export async function signIn({
  page,
  account,
  next,
}: {
  page: Page;
  account: Account;
  next: string;
}) {
  await page.goto(`/login?${new URLSearchParams({ next })}`);
  await submitSignIn({ page, account });
  await page.waitForURL((url) => url.pathname === next);
}

export const test = base.extend<BlogFixtures>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright は第 1 引数に分割代入を求める
  extraHTTPHeaders: async ({}, use) => {
    // 登録とログインの回数制限は IP ごとなので、テストごとに別の人として数えさせる
    const clientIp = `127.${randomInt(1, 255)}.${randomInt(1, 255)}.${randomInt(1, 255)}`;
    await use({ "x-forwarded-for": clientIp });
  },

  // biome-ignore lint/correctness/noEmptyPattern: 同上
  sql: async ({}, use) => {
    const sql = postgres(databaseUrl, { max: 1 });
    await use(sql);
    await sql.end();
  },

  openContext: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async (options) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      // 記事や商品のリンク先として書いた外部のサイトへは、実際には接続しない
      await context.route(
        (url) => url.protocol.startsWith("http") && url.origin !== appUrl,
        (route) =>
          route.fulfill({
            contentType: "text/html; charset=utf-8",
            body: "<title>外部のページ</title>",
          }),
      );
      return context;
    });
    await Promise.all(contexts.map((context) => context.close()));
  },

  createAccount: async ({ playwright, extraHTTPHeaders, sql }, use) => {
    const userIds: string[] = [];
    await use(async ({ email }) => {
      await sql`delete from "user" where email = ${email}`;
      const password = randomBytes(24).toString("base64url");
      const request = await playwright.request.newContext({
        baseURL: appUrl,
        extraHTTPHeaders: { ...extraHTTPHeaders, origin: appUrl },
      });
      const response = await request.post("/api/auth/sign-up/email", {
        data: { email, password, name: "ブログE2E 架空利用者" },
      });
      expect(response.status(), await response.text()).toBe(200);
      const { user } = (await response.json()) as { user: { id: string } };
      await request.dispose();
      userIds.push(user.id);
      await sql`update "user" set email_verified = true where id = ${user.id}`;
      return { userId: user.id, email, password };
    });
    // 原稿、画像、商品、接続は利用者と一緒に消える
    if (userIds.length > 0) await sql`delete from "user" where id = any(${userIds})`;
  },

  owner: async ({ createAccount }, use, { parallelIndex }) => {
    await use(await createAccount({ email: buildOwnerEmail({ parallelIndex }) }));
  },

  studio: async ({ openContext, owner }, use) => {
    const page = await (await openContext()).newPage();
    await signIn({ page, account: owner, next: "/lab/blog/manage" });
    await expect(page.getByRole("heading", { name: "ブログ管理" })).toBeVisible();
    await use(page);
  },

  visitor: async ({ openContext }, use) => {
    await use(await (await openContext()).newPage());
  },
});

/** 送信済みの画像は hash で 1 つにまとめられるので、毎回違う色で作る。 */
export async function createPhoto() {
  const [r, g, b] = randomBytes(3);
  return {
    name: `架空の写真-${randomUUID()}.png`,
    mimeType: "image/png",
    buffer: await sharp({
      create: { width: 900, height: 600, channels: 3, background: { r, g, b } },
    })
      .png()
      .toBuffer(),
  };
}

export async function expectNoHorizontalScroll({ page }: { page: Page }) {
  const { content, screen } = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
  }));
  expect(content, `${page.url()} の横幅`).toBeLessThanOrEqual(screen);
}

export { expect };
