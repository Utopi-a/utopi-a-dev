// @vitest-environment node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, it, vi } from "vitest";
import { handleMcp } from "@/features/blog/mcp/transport";
import type { AgentActor } from "@/features/blog/model";

vi.hoisted(() => {
  vi.stubEnv("BETTER_AUTH_SECRET", "unit-test-secret-that-is-not-used-anywhere");
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
});
const origin = "https://blog.example";
const endpoint = `${origin}/mcp`;
const agent = { type: "agent", userId: "owner", tokenId: "connection" } as AgentActor;
const mcpHeaders = {
  accept: "application/json, text/event-stream",
  "content-type": "application/json",
};
const ping = { jsonrpc: "2.0", id: 1, method: "ping" };

function post({
  body,
  headers = mcpHeaders,
}: {
  body: BodyInit;
  headers?: Record<string, string>;
}) {
  const request = new Request(endpoint, {
    method: "POST",
    headers,
    body,
    duplex: "half",
  } as RequestInit);
  return handleMcp({ request, agent, origin });
}

function initialize({ protocolVersion }: { protocolVersion: string }) {
  return JSON.stringify({
    jsonrpc: "2.0",
    id: "init",
    method: "initialize",
    params: { protocolVersion, capabilities: {}, clientInfo: { name: "test", version: "1" } },
  });
}

async function connectClient() {
  const responses: Response[] = [];
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(endpoint), {
      fetch: async (url, init) => {
        const request = new Request(url, init);
        // route は POST だけを公開する
        const response =
          request.method === "POST"
            ? await handleMcp({ request, agent, origin })
            : new Response(null, { status: 405 });
        responses.push(response.clone());
        return response;
      },
    }),
  );
  return { client, responses };
}

describe("handleMcp", () => {
  it("公式クライアントが接続してツールの一覧を読め、セッションを作らない", async () => {
    const { client, responses } = await connectClient();
    const { tools } = await client.listTools();
    await client.close();

    expect(tools.length).toBeGreaterThan(0);
    const answered = responses.filter((response) => response.status === 200);
    expect(answered).toHaveLength(2);
    for (const response of answered) {
      expect(response.headers.get("content-type")).toBe("application/json");
      expect(response.headers.get("mcp-session-id")).toBeNull();
    }
  });

  it("同じ id の同時リクエストに、それぞれの応答を返す", async () => {
    const [pong, listed] = await Promise.all([
      post({ body: JSON.stringify(ping) }),
      post({ body: JSON.stringify({ ...ping, method: "tools/list" }) }),
    ]);

    expect(await pong.json()).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
    expect(await listed.json()).toMatchObject({ id: 1, result: { tools: expect.any(Array) } });
  });

  it.each([
    { requested: "2025-03-26", negotiated: "2025-03-26" },
    { requested: "2025-06-18", negotiated: "2025-06-18" },
    { requested: "2025-11-25", negotiated: "2025-11-25" },
    { requested: "2099-01-01", negotiated: "2025-11-25" },
  ])("initialize の版 $requested に $negotiated で応じる", async ({ requested, negotiated }) => {
    const response = await post({ body: initialize({ protocolVersion: requested }) });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: "init",
      result: { protocolVersion: negotiated },
    });
  });

  it("initialize の無い新しい版には、クライアントが initialize へ切り替えられる 400 を返す", async () => {
    const response = await post({
      body: JSON.stringify({ ...ping, method: "server/discover" }),
      headers: { ...mcpHeaders, "mcp-protocol-version": "2026-07-28" },
    });

    expect(response.status).toBe(400);
    // -32022 などを返すと新しい版のサーバーとみなされ、initialize へ切り替わらない
    expect(await response.json()).toMatchObject({ error: { code: -32000 } });
  });

  it.each([
    { name: "initialized", method: "notifications/initialized" },
    { name: "未知の通知", method: "notifications/unknown" },
  ])("$name は本文の無い 202 で受け取る", async ({ method }) => {
    const response = await post({ body: JSON.stringify({ jsonrpc: "2.0", method }) });

    expect(response.status).toBe(202);
    expect(await response.text()).toBe("");
  });

  it("未知のメソッドは Method not found を返す", async () => {
    const response = await post({ body: JSON.stringify({ ...ping, method: "posts/publish" }) });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: 1, error: { code: -32601 } });
  });

  it.each([
    { name: "壊れた JSON", body: "{", code: -32700, id: null },
    { name: "空の本文", body: "", code: -32700, id: null },
    { name: "batch", body: JSON.stringify([ping]), code: -32600, id: null },
    { name: "空の batch", body: "[]", code: -32600, id: null },
    { name: "オブジェクトでない値", body: "null", code: -32600, id: null },
    {
      name: "jsonrpc の無いリクエスト",
      body: JSON.stringify({ id: 7, method: "ping" }),
      code: -32600,
      id: 7,
    },
    {
      name: "id が null のリクエスト",
      body: JSON.stringify({ ...ping, id: null }),
      code: -32600,
      id: null,
    },
    {
      name: "method が文字列でない通知",
      body: JSON.stringify({ jsonrpc: "2.0", method: 1 }),
      code: -32600,
      id: null,
    },
  ])("$name を 400 と JSON-RPC のエラーで断る", async ({ body, code, id }) => {
    const response = await post({ body });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      jsonrpc: "2.0",
      error: { code, message: expect.any(String) },
      id,
    });
  });

  it.each([
    { name: "JSON 以外の本文", header: { "content-type": "text/plain" }, status: 415 },
    {
      name: "引数にだけ application/json を含む本文",
      header: { "content-type": "text/plain; a=application/json" },
      status: 415,
    },
    { name: "SSE を受け取れない Accept", header: { accept: "application/json" }, status: 406 },
    { name: "JSON を受け取れない Accept", header: { accept: "text/event-stream" }, status: 406 },
  ])("$name を $status で断る", async ({ header, status }) => {
    const response = await post({
      body: JSON.stringify(ping),
      headers: { ...mcpHeaders, ...header },
    });

    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({
      jsonrpc: "2.0",
      error: { code: -32000 },
      id: null,
    });
  });

  it("charset の付いた application/json を受け付ける", async () => {
    const response = await post({
      body: JSON.stringify(ping),
      headers: { ...mcpHeaders, "content-type": "application/json; charset=utf-8" },
    });

    expect(response.status).toBe(200);
  });

  it("1MB ちょうどは受け付け、1 バイトでも超えると 413 で断る", async () => {
    const limit = 1_048_576;
    const body = JSON.stringify(ping).padEnd(limit, " ");

    expect((await post({ body })).status).toBe(200);
    const tooLarge = await post({ body: `${body} ` });
    expect(tooLarge.status).toBe(413);
    expect(await tooLarge.json()).toMatchObject({
      jsonrpc: "2.0",
      error: { code: -32000 },
      id: null,
    });
  });

  it("小さい Content-Length を名乗る終わらない本文を、上限で読むのをやめて断る", async () => {
    let sentBytes = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sentBytes += 65_536;
        controller.enqueue(new Uint8Array(65_536).fill(0x20));
      },
    });

    const response = await post({ body, headers: { ...mcpHeaders, "content-length": "10" } });

    expect(response.status).toBe(413);
    expect(sentBytes).toBeLessThan(1_310_720);
  });
});
