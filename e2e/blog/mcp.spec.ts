import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import sharp from "sharp";
import { appUrl } from "./environment";
import { expect, test } from "./fixtures";
import { openView, writeBody } from "./studio-steps";

const resource = `${appUrl}/api/blog/mcp`;
const claude = { name: "Claude", redirectUri: "https://claude.ai/api/mcp/auth_callback" };
const chatGpt = {
  name: "ChatGPT",
  redirectUri: "https://chatgpt.com/connector_platform_oauth_redirect",
};

type Client = typeof claude;
type Grant = { clientId: string; redirectUri: string; code: string; verifier: string };
type ToolResult<T> = { isError?: boolean; structuredContent: T };

function registerClient({ request, client }: { request: APIRequestContext; client: Client }) {
  return request.post("/api/blog/oauth/register", {
    data: {
      client_name: client.name,
      redirect_uris: [client.redirectUri],
      token_endpoint_auth_method: "none",
    },
  });
}

/**
 * Playwright の route は転送先のリクエストを捕まえない。
 * 外部への転送を画面内の移動に置き換え、openContext の偽の応答で受ける。
 */
async function keepRedirectsLocal({ page }: { page: Page }) {
  await page.route(`${appUrl}/**`, async (route) => {
    if (!route.request().isNavigationRequest()) return route.fallback();
    const response = await route.fetch({ maxRedirects: 0 });
    const location = response.headers().location;
    if (!location || new URL(location, route.request().url()).origin === appUrl) {
      return route.fulfill({ response });
    }
    await route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `<script>location.replace(${JSON.stringify(location)})</script>`,
    });
  });
}

async function answerAuthorization({
  studio,
  request,
  client,
  answer,
  canPublish = false,
}: {
  studio: Page;
  request: APIRequestContext;
  client: Client;
  canPublish?: boolean;
  answer: "接続を許可" | "キャンセル";
}) {
  const registration = await registerClient({ request, client });
  expect(registration.status(), await registration.text()).toBe(201);
  const { client_id: clientId } = (await registration.json()) as { client_id: string };
  const verifier = randomBytes(32).toString("base64url");
  const state = randomUUID();
  await studio.goto(
    `/lab/blog/authorize?${new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: client.redirectUri,
      scope: "blog:write",
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource,
    })}`,
  );
  if (canPublish) await studio.getByRole("checkbox", { name: /公開・取り下げ・削除/ }).check();
  await expect(studio.getByText(/画像のアップロード/)).toBeVisible();
  await studio.getByRole("button", { name: answer, exact: true }).click();
  await studio.waitForURL((url) => url.origin + url.pathname === client.redirectUri);
  const callback = new URL(studio.url()).searchParams;
  expect(callback.get("state")).toBe(state);
  expect(callback.get("iss")).toBe(appUrl);
  return { callback, clientId, verifier };
}

async function approve(options: {
  canPublish?: boolean;
  studio: Page;
  request: APIRequestContext;
  client: Client;
}): Promise<Grant> {
  const { callback, clientId, verifier } = await answerAuthorization({
    ...options,
    answer: "接続を許可",
  });
  expect(callback.get("error")).toBeNull();
  const code = callback.get("code");
  if (!code) throw new Error("認可コードが返っていません");
  return { clientId, verifier, code, redirectUri: options.client.redirectUri };
}

function exchange({ request, grant }: { request: APIRequestContext; grant: Grant }) {
  return request.post("/api/blog/oauth/token", {
    form: {
      grant_type: "authorization_code",
      client_id: grant.clientId,
      redirect_uri: grant.redirectUri,
      code: grant.code,
      code_verifier: grant.verifier,
      resource,
    },
  });
}

async function getAccessToken(options: { request: APIRequestContext; grant: Grant }) {
  const response = await exchange(options);
  expect(response.status()).toBe(200);
  const token = (await response.json()) as { access_token: string; token_type: string };
  expect(token.token_type.toLowerCase()).toBe("bearer");
  expect(token.access_token).toBeTruthy();
  expect(token).not.toHaveProperty("refresh_token");
  return token.access_token;
}

function postMcp({
  request,
  token,
  origin,
  method,
  params = {},
}: {
  request: APIRequestContext;
  token?: string;
  origin?: string;
  method: string;
  params?: object;
}) {
  return request.post(resource, {
    headers: {
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(origin ? { origin } : {}),
    },
    data: { jsonrpc: "2.0", id: 1, method, params },
  });
}

async function callMcp<T>(options: Parameters<typeof postMcp>[0]) {
  const response = await postMcp(options);
  expect(response.status(), await response.text()).toBe(200);
  const message = (await response.json()) as { result: T; error?: unknown };
  expect(message.error).toBeUndefined();
  return message.result;
}

test("接続先の情報を公開し、匿名の利用と信頼していない戻り先の登録を断る", async ({ visitor }) => {
  const { request } = visitor;
  const protectedResource = await request.get("/.well-known/oauth-protected-resource/api/blog/mcp");
  expect(protectedResource.status()).toBe(200);
  expect(await protectedResource.json()).toMatchObject({
    resource,
    authorization_servers: [appUrl],
    scopes_supported: ["blog:write"],
  });
  const server = await request.get("/.well-known/oauth-authorization-server");
  expect(server.status()).toBe(200);
  expect(await server.json()).toMatchObject({
    issuer: appUrl,
    authorization_endpoint: `${appUrl}/lab/blog/authorize`,
    token_endpoint: `${appUrl}/api/blog/oauth/token`,
    registration_endpoint: `${appUrl}/api/blog/oauth/register`,
    code_challenge_methods_supported: ["S256"],
  });

  const anonymous = await postMcp({ request, method: "tools/list" });
  expect(anonymous.status()).toBe(401);
  expect(anonymous.headers()["www-authenticate"]).toContain(
    `${appUrl}/.well-known/oauth-protected-resource/api/blog/mcp`,
  );

  const untrusted = await registerClient({
    request,
    client: { name: "Claude", redirectUri: "https://attacker.example/api/mcp/auth_callback" },
  });
  expect(untrusted.status()).toBe(400);
  expect(await untrusted.json()).not.toHaveProperty("client_id");
});

for (const client of [claude, chatGpt]) {
  test(`${client.name} から下書きを作り、人の編集を上書きせず、取り消すと使えなくなる`, async ({
    studio,
    visitor,
  }) => {
    const { request } = visitor;
    await keepRedirectsLocal({ page: studio });
    const grant = await approve({ studio, request, client });
    const token = await getAccessToken({ request, grant });

    await test.step("接続して道具の一覧を得る", async () => {
      const initialized = await callMcp<{ serverInfo: { name: string } }>({
        request,
        token,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: client.name, version: "1.0.0" },
        },
      });
      expect(initialized.serverInfo.name).toBe("utopi-a-blog");
      const { tools } = await callMcp<{ tools: { name: string }[] }>({
        request,
        token,
        method: "tools/list",
      });
      expect(tools.map(({ name }) => name).sort()).toEqual([
        "check_post",
        "create_draft",
        "get_post",
        "list_posts",
        "list_products",
        "propose_edit",
        "save_draft",
        "upload_asset",
      ]);
      const crossOrigin = await postMcp({
        request,
        token,
        origin: "https://attacker.example",
        method: "tools/list",
      });
      expect(crossOrigin.status()).toBe(403);
    });

    const draft = {
      title: `架空の ${client.name} の下書き`,
      excerpt: "架空の概要",
      body: "AI が書いた本文。",
      tags: ["架空"],
    };
    const id = randomUUID();
    const created = await callMcp<
      ToolResult<{ saved: { postId: string; slug: string; revision: number }; reviewUrl: string }>
    >({
      request,
      token,
      method: "tools/call",
      params: { name: "create_draft", arguments: { id, kind: "article", ...draft } },
    });
    expect(created.isError ?? false).toBe(false);
    const { saved, reviewUrl } = created.structuredContent;
    expect(saved.postId).toBe(id);
    expect(reviewUrl).toBe(`${appUrl}/lab/blog/manage/${id}`);
    expect((await visitor.goto(`/blog/${saved.slug}`))?.status()).toBe(404);

    await test.step("エージェント同士の更新では版の競合を返す", async () => {
      const save = (body: string) =>
        callMcp<ToolResult<{ code: string; currentRevision: number; saved: { revision: number } }>>(
          {
            request,
            token,
            method: "tools/call",
            params: {
              name: "save_draft",
              arguments: { ...draft, postId: id, expectedRevision: saved.revision, body },
            },
          },
        );
      const updated = await save("AI が先に直した本文。");
      expect(updated.structuredContent.saved.revision).toBe(saved.revision + 1);
      const collision = await save("遅れて届いた別の原稿。");
      expect(collision.isError).toBe(true);
      expect(collision.structuredContent.code).toBe("conflict");
      expect(collision.structuredContent.currentRevision).toBe(saved.revision + 1);
    });
    await test.step("人が直した後の古い版からの保存を断る", async () => {
      await studio.goto(reviewUrl);
      await openView({ studio, view: "編集" });
      const body = studio.getByRole("textbox", { name: "Markdown" });
      await expect(body).toHaveValue("AI が先に直した本文。");
      await writeBody({ studio, body: "人が直した本文。" });
      const stale = await callMcp<ToolResult<{ code: string; currentRevision: number }>>({
        request,
        token,
        method: "tools/call",
        params: {
          name: "save_draft",
          arguments: {
            ...draft,
            postId: id,
            expectedRevision: saved.revision,
            body: "古い版から書いた本文。",
          },
        },
      });
      expect(stale.isError).toBe(true);
      expect(stale.structuredContent.code).toBe("forbidden");
      expect(stale.structuredContent.currentRevision).toBeGreaterThan(saved.revision + 1);
      await studio.reload();
      await openView({ studio, view: "編集" });
      await expect(body).toHaveValue("人が直した本文。");
    });

    await test.step("接続を取り消す", async () => {
      await studio.goto("/lab/blog/connections");
      await studio
        .getByRole("button", { name: `「${client.name}」を取り消す`, exact: true })
        .click();
      await studio
        .getByRole("dialog", { name: `「${client.name}」を取り消しますか？` })
        .getByRole("button", { name: "取り消す", exact: true })
        .click();
      await expect(studio.getByText(`「${client.name}」を取り消しました`)).toBeVisible();
      expect((await postMcp({ request, token, method: "tools/list" })).status()).toBe(401);
    });
  });
}

test("画像を Base64 で受け取って非公開で保存し、再送では同じ画像を返す", async ({
  studio,
  visitor,
}) => {
  const { request } = visitor;
  await keepRedirectsLocal({ page: studio });
  const grant = await approve({ studio, request, client: chatGpt });
  const token = await getAccessToken({ request, grant });
  const fileName = "架空の写真.png";
  // 圧縮の効かない画像で、案内している 750KiB に近い大きさにする
  const photo = await sharp(randomBytes(500 * 500 * 3), {
    raw: { width: 500, height: 500, channels: 3 },
  })
    .png()
    .toBuffer();
  expect(photo.length).toBeGreaterThan(700 * 1024);
  expect(photo.length).toBeLessThanOrEqual(750 * 1024);
  const dataBase64 = photo.toString("base64");
  const call = (args: Record<string, unknown>) => ({
    request,
    method: "tools/call",
    params: { name: "upload_asset", arguments: args },
  });
  const upload = (args: Record<string, unknown>) =>
    callMcp<
      ToolResult<{
        code: string;
        asset: { id: string; url: string; fileName: string; width: number; height: number };
      }> & { content: { text: string }[] }
    >({ ...call(args), token });
  const listAssets = async () => {
    const response = await studio.request.get("/api/blog/assets");
    expect(response.status()).toBe(200);
    return ((await response.json()) as { assets: { id: string }[] }).assets;
  };

  await test.step("認証の無い送信、壊れた Base64、画像でないもの、大きすぎるものを断る", async () => {
    expect((await postMcp(call({ fileName, dataBase64 }))).status()).toBe(401);
    for (const [name, args, field] of [
      ["空", { fileName, dataBase64: "" }, "dataBase64"],
      ["padding が無い", { fileName, dataBase64: "QQ" }, "dataBase64"],
      ["余りのビットが 0 でない", { fileName, dataBase64: "QR==" }, "dataBase64"],
      ["URL 用の文字", { fileName, dataBase64: "-_-_" }, "dataBase64"],
      ["改行を含む", { fileName, dataBase64: "QUFB\nQUFB" }, "dataBase64"],
      ["data URL", { fileName, dataBase64: "data:image/png;base64,QUFB" }, "dataBase64"],
      ["空のファイル名", { fileName: "", dataBase64: "QUFB" }, "fileName"],
      ["長すぎるファイル名", { fileName: "a".repeat(201), dataBase64: "QUFB" }, "fileName"],
      ["知らない引数", { fileName, dataBase64: "QUFB", url: "https://example.com/a.png" }, "url"],
    ] as const) {
      const rejected = await upload(args);
      expect(rejected.isError, name).toBe(true);
      expect(rejected.content[0].text, name).toContain("Input validation error");
      expect(rejected.content[0].text, name).toContain(field);
    }

    const notImage = await upload({
      fileName,
      dataBase64: Buffer.from("画像ではない文字列").toString("base64"),
    });
    expect(notImage.isError).toBe(true);
    expect(notImage.structuredContent.code).toBe("invalid");

    const tooLarge = await postMcp({
      ...call({ fileName, dataBase64: Buffer.alloc(1024 * 1024).toString("base64") }),
      token,
    });
    expect(tooLarge.status()).toBe(413);
    expect(await listAssets()).toEqual([]);
  });

  const uploaded = await upload({ fileName, dataBase64 });
  expect(uploaded.isError ?? false).toBe(false);
  const { asset } = uploaded.structuredContent;
  expect(asset).toMatchObject({
    url: `/blog/media/${asset.id}`,
    fileName,
    width: 500,
    height: 500,
  });

  await test.step("再送では同じ画像を返し、増やさない", async () => {
    const resent = await upload({ fileName: "別の名前.png", dataBase64 });
    expect(resent.structuredContent.asset).toEqual(asset);
    expect((await listAssets()).map(({ id }) => id)).toEqual([asset.id]);
  });

  await test.step("公開した記事で使うまで、持ち主にだけ見せる", async () => {
    expect((await request.get(asset.url)).status()).toBe(404);
    const owned = await studio.request.get(asset.url);
    expect(owned.status()).toBe(200);
    expect(owned.headers()["cache-control"]).toBe("private, no-store");
    expect(await sharp(await owned.body()).metadata()).toMatchObject({ width: 500, height: 500 });
  });
});

test("接続のキャンセル、違う PKCE、認可コードの再利用ではトークンを渡さない", async ({
  studio,
  visitor,
}) => {
  const { request } = visitor;
  await keepRedirectsLocal({ page: studio });

  const { callback } = await answerAuthorization({
    studio,
    request,
    client: claude,
    answer: "キャンセル",
  });
  expect(callback.get("error")).toBe("access_denied");
  expect(callback.get("code")).toBeNull();

  const intercepted = await approve({ studio, request, client: claude });
  const wrongVerifier = await exchange({
    request,
    grant: { ...intercepted, verifier: randomBytes(32).toString("base64url") },
  });
  expect(wrongVerifier.status()).toBe(400);
  expect(await wrongVerifier.json()).toMatchObject({ error: "invalid_grant" });

  // 違う PKCE で認可コードが失効する実装でも、再利用だけを確かめられるように取り直す
  const grant = await approve({ studio, request, client: claude });
  await getAccessToken({ request, grant });
  const replayed = await exchange({ request, grant });
  expect(replayed.status()).toBe(400);
  expect(await replayed.json()).toMatchObject({ error: "invalid_grant" });
});

test("公開を許可した接続だけが版を指定して公開し、取り下げてから削除できる", async ({
  studio,
  visitor,
}) => {
  const { request } = visitor;
  await keepRedirectsLocal({ page: studio });
  const grant = await approve({ studio, request, client: claude, canPublish: true });
  const token = await getAccessToken({ request, grant });
  const id = randomUUID();
  const invoke = (name: string, args: Record<string, unknown>) =>
    callMcp<
      ToolResult<{ saved: { slug: string; revision: number }; deleted: string; code: string }>
    >({ request, token, method: "tools/call", params: { name, arguments: args } });
  const draft = await invoke("create_draft", {
    id,
    kind: "short",
    title: "",
    body: "公開テストの短文。",
  });
  const path = `/blog/${draft.structuredContent.saved.slug}`;
  const args = { postId: id, expectedRevision: draft.structuredContent.saved.revision };
  expect(
    (await invoke("publish_post", { ...args, expectedRevision: 2 })).structuredContent.code,
  ).toBe("conflict");
  expect((await invoke("publish_post", args)).structuredContent.saved.revision).toBe(1);
  expect((await visitor.goto(path))?.status()).toBe(200);
  expect((await invoke("delete_post", { ...args, confirmDelete: true })).isError).toBe(true);
  expect((await invoke("withdraw_post", args)).structuredContent.saved.revision).toBe(1);
  expect((await visitor.goto(path))?.status()).toBe(404);
  expect((await invoke("delete_post", args)).isError).toBe(true);
  expect(
    (await invoke("delete_post", { ...args, confirmDelete: true })).structuredContent.deleted,
  ).toBe(id);
  expect((await invoke("get_post", { postId: id })).structuredContent.code).toBe("not-found");
});
