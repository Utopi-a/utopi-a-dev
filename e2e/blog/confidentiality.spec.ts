import { randomUUID } from "node:crypto";
import type { APIRequestContext, Request } from "@playwright/test";
import sharp from "sharp";
import { createPhoto, expect, signIn, test } from "./fixtures";
import { addComment, openView, publish, writeArticle, writeBody } from "./studio-steps";

type Outsider = { name: string; request: APIRequestContext; code: string };

async function read({
  request,
  path,
  rsc,
}: {
  request: APIRequestContext;
  path: string;
  rsc?: boolean;
}) {
  const response = await request.get(path, { headers: rsc ? { rsc: "1" } : {} });
  return {
    status: response.status(),
    type: response.headers()["content-type"] ?? "",
    body: (await response.body()).toString("utf8"),
  };
}

function isAction(request: Request) {
  return request.method() === "POST" && Boolean(request.headers()["next-action"]);
}

async function replayAction({ request, action }: { request: APIRequestContext; action: Request }) {
  const {
    "next-action": id,
    "content-type": type,
    "next-router-state-tree": tree,
  } = action.headers();
  const response = await request.post(action.url(), {
    headers: {
      accept: "text/x-component",
      origin: new URL(action.url()).origin,
      "next-action": id,
      "content-type": type,
      "next-router-state-tree": tree,
    },
    data: action.postDataBuffer() ?? undefined,
  });
  return response.text();
}

test("持ち主でない人は、どの経路からも下書きの内容を得られない", async ({
  studio,
  visitor,
  openContext,
  createAccount,
  sql,
}) => {
  test.slow();
  const seal = `seal${randomUUID().replaceAll("-", "")}`;
  const publicText = "公開してよい本文。";
  const actions: Request[] = [];
  studio.on("request", (request) => {
    if (isAction(request)) actions.push(request);
  });

  const draft = await writeArticle({
    studio,
    title: `下書きの題名 ${seal}`,
    body: `下書きの本文 ${seal}`,
  });
  await studio.getByRole("textbox", { name: "概要" }).fill(`下書きの概要 ${seal}`);
  const choosing = studio.waitForEvent("filechooser");
  await studio.getByRole("button", { name: "画像", exact: true }).click();
  await (await choosing).setFiles(await createPhoto());
  const body = studio.getByRole("textbox", { name: "Markdown" });
  await expect(body).toHaveValue(/\/blog\/media\//);
  const mediaPath = /\/blog\/media\/[0-9a-f-]{36}/.exec(await body.inputValue())?.[0] as string;
  await addComment({ studio, paragraph: "下書きの本文", comment: `メモ ${seal}` });

  const published = await writeArticle({ studio, title: "公開中の題名", body: publicText });
  const { path: publicPath } = await publish({ studio });
  await visitor.goto(publicPath);
  const ogImage = await visitor.locator('meta[property="og:image"]').getAttribute("content");
  const imagePath = new URL(ogImage as string).pathname;
  expect(imagePath).toContain(publicPath);
  const imageBefore = await visitor.request.get(imagePath);
  expect(imageBefore.status()).toBe(200);
  expect(imageBefore.headers()["content-type"]).toBe("image/png");
  expect(imageBefore.url()).toContain(imagePath);
  expect(await sharp(await imageBefore.body()).metadata()).toMatchObject({
    width: 1200,
    height: 630,
    format: "png",
  });
  const twitterImage = await visitor.locator('meta[name="twitter:image"]').getAttribute("content");
  const twitterImagePath = new URL(twitterImage as string).pathname;
  expect(twitterImage).toBe(ogImage);
  const twitterResponse = await visitor.request.get(twitterImagePath);
  expect(twitterResponse.status()).toBe(200);
  expect(twitterResponse.headers()["content-type"]).toBe("image/png");
  expect((await twitterResponse.body()).equals(await imageBefore.body())).toBe(true);
  await openView({ studio, view: "編集" });
  await studio.getByRole("textbox", { name: "題名" }).fill(`公開後の題名 ${seal}`);
  await writeBody({ studio, body: `公開後の本文 ${seal}` });
  await openView({ studio, view: "変更点" });
  await expect(
    studio.getByRole("region", { name: "変更点" }).getByRole("deletion").first(),
  ).toBeVisible();
  // 公開はせず、確認の画面が読む内容だけを取らせる
  await studio.getByRole("button", { name: "更新を公開", exact: true }).click();
  const dialog = studio.getByRole("dialog", { name: "更新を公開しますか" });
  await expect(dialog.getByRole("button", { name: "更新を公開" })).toBeEnabled();
  await dialog.getByRole("button", { name: "戻る" }).click();

  const member = await (await openContext()).newPage();
  const account = await createAccount({ email: `blog-e2e-${randomUUID()}@example.invalid` });
  await signIn({ page: member, account, next: "/lab/blog/manage" });
  await expect(member.getByText("このアカウントではブログを管理できません。")).toBeVisible();
  const outsiders: Outsider[] = [
    { name: "匿名", request: visitor.request, code: "unauthenticated" },
    { name: "持ち主でない利用者", request: member.request, code: "forbidden" },
  ];

  const ownerOnlyPaths = [
    "/lab/blog/manage",
    ...[draft, published].flatMap(({ postId }) => [
      `/lab/blog/manage/${postId}`,
      `/lab/blog/manage/${postId}?view=edit`,
    ]),
    "/lab/blog/products",
    "/lab/blog/connections",
  ];
  const ownerOnlyApis = [
    "/api/blog/export",
    `/api/blog/export?post=${draft.postId}`,
    `/api/blog/export?post=${published.postId}`,
    "/api/blog/assets",
  ];
  const agentApis = [
    "/api/blog/agent/posts",
    `/api/blog/agent/posts/${draft.postId}`,
    `/api/blog/agent/posts/${draft.postId}/comments`,
    `/api/blog/agent/posts/${draft.postId}/check`,
    "/api/blog/agent/products",
  ];

  await test.step("持ち主には同じ経路で内容が返る", async () => {
    for (const path of [
      ownerOnlyPaths[0],
      ownerOnlyPaths[1],
      ownerOnlyPaths[3],
      ...ownerOnlyApis.slice(0, 3),
    ]) {
      expect((await read({ request: studio.request, path })).body, path).toContain(seal);
    }
    expect((await studio.request.get(mediaPath)).status()).toBe(200);
  });

  await test.step("管理画面、画像、書き出し、API", async () => {
    for (const { name, request, code } of outsiders) {
      for (const path of ownerOnlyPaths) {
        for (const rsc of [false, true]) {
          expect((await read({ request, path, rsc })).body, `${name} ${path}`).not.toContain(seal);
        }
      }
      for (const path of ownerOnlyApis) {
        const response = await read({ request, path });
        expect(response.status, `${name} ${path}`).toBe(code === "forbidden" ? 403 : 401);
        expect(response.body, `${name} ${path}`).not.toContain(seal);
      }
      for (const path of agentApis) {
        const response = await read({ request, path });
        expect(response.status, `${name} ${path}`).toBe(401);
        expect(response.body, `${name} ${path}`).not.toContain(seal);
      }
      expect((await request.get(mediaPath)).status(), `${name} ${mediaPath}`).toBe(404);
    }
  });

  await test.step("持ち主が送った Server Action を、そのまま送り直す", async () => {
    // 読み取り、保存、メモ、点検、公開が、別々の action として含まれている
    expect(new Set(actions.map((action) => action.headers()["next-action"])).size).toBeGreaterThan(
      6,
    );
    const readRevisions = () =>
      sql`select id, revision, title, body from blog_post
        where id in (${draft.postId}, ${published.postId}) order by id`;
    const before = await readRevisions();
    for (const { name, request, code } of outsiders) {
      const responses = await Promise.all(
        actions.map((action) => replayAction({ request, action })),
      );
      for (const response of responses) {
        expect(response, name).toContain(`"code":"${code}"`);
        expect(response, name).not.toContain(seal);
      }
    }
    expect(await readRevisions()).toEqual(before);
  });

  await test.step("公開側のページと配信", async () => {
    const [{ slug: draftSlug }] = await sql`select slug from blog_post where id = ${draft.postId}`;
    // 画像の中の文字は読めないので、公開後に下書きの題名を変えても画像が同じことで見る
    const imageAfter = await visitor.request.get(imagePath);
    expect((await imageAfter.body()).equals(await imageBefore.body())).toBe(true);

    for (const { name, request } of outsiders) {
      for (const path of ["/blog", publicPath]) {
        const html = await read({ request, path });
        const rsc = await read({ request, path, rsc: true });
        expect(rsc.type).toContain("text/x-component");
        for (const { body } of [html, rsc]) {
          expect(body, `${name} ${path}`).toContain("公開中の題名");
          expect(body, `${name} ${path}`).not.toContain(seal);
          expect(body, `${name} ${path}`).not.toContain(draftSlug);
        }
      }
      for (const path of ["/blog/feed.xml", "/sitemap.xml"]) {
        const { body } = await read({ request, path });
        expect(body, `${name} ${path}`).toContain(publicPath);
        expect(body, `${name} ${path}`).not.toContain(seal);
        expect(body, `${name} ${path}`).not.toContain(draftSlug);
      }
      for (const path of [publicPath, imagePath]) {
        const draftPath = path.replace(publicPath, `/blog/${draftSlug}`);
        const response = await read({ request, path: draftPath });
        expect(response.status, `${name} ${draftPath}`).toBe(404);
        expect(response.body, `${name} ${draftPath}`).not.toContain(seal);
      }
    }
    // 検索の応答は検索語を写すので、応答の文字列ではなく結果の有無で見る
    await visitor.goto(`/blog?q=${seal}`);
    await expect(visitor.getByText("条件に合う記事はありません")).toBeVisible();
    await expect(visitor.locator('meta[property="og:url"]')).toHaveAttribute("content", /\/blog$/);
    for (const selector of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) {
      const image = await visitor.locator(selector).getAttribute("content");
      const { pathname } = new URL(image as string);
      expect(pathname, selector).toBe("/blog-cover.png");
      const response = await visitor.request.get(pathname);
      expect(response.status(), selector).toBe(200);
      expect(response.headers()["content-type"], selector).toBe("image/png");
      expect(await sharp(await response.body()).metadata()).toMatchObject({
        width: 1200,
        height: 630,
        format: "png",
      });
    }
  });
});
