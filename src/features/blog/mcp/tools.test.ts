// @vitest-environment node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBlogMcpServer } from "@/features/blog/mcp/tools";
import type { AgentActor } from "@/features/blog/model";

// 画像の処理が読み込む認証の設定は、import した時点で環境変数を求める
vi.hoisted(() => {
  vi.stubEnv("BETTER_AUTH_SECRET", "unit-test-secret-that-is-not-used-anywhere");
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
});

const postId = "0b0e7a52-6a0c-4d0f-9d0e-2f4f3f0a1b2c";
const content = { title: "題名", excerpt: "", body: "本文", tags: [] };

let client: Client;

beforeEach(async () => {
  // 誰も待ち受けていない port。入力の検査を抜けた呼び出しは DB の例外になる
  vi.stubEnv("DATABASE_URL", "postgresql://nobody:db-password@127.0.0.1:1/none");
  const server = createBlogMcpServer({
    agent: { type: "agent", userId: "owner", tokenId: "token" } as AgentActor,
    origin: "https://blog.example.com",
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "1.0.0" });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
});

afterEach(async () => {
  await client.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function findTool(name: string) {
  const { tools } = await client.listTools();
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`${name} がありません`);
  return tool;
}

describe("ツールの一覧", () => {
  it("読み取りと下書き・改稿案・画像の追加だけを出し、公開や削除を出さない", async () => {
    const { tools } = await client.listTools();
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
  });

  it.each([
    ["list_posts", true, false, true],
    ["get_post", true, false, true],
    ["check_post", true, false, true],
    ["list_products", true, false, true],
    ["create_draft", false, false, true],
    ["save_draft", false, true, true],
    ["propose_edit", false, false, false],
    ["upload_asset", false, false, true],
  ])("%s の副作用と必要な権限を示す", async (name, readOnlyHint, destructiveHint, idempotentHint) => {
    const tool = await findTool(name);
    expect(tool.annotations).toEqual({
      readOnlyHint,
      destructiveHint,
      idempotentHint,
      openWorldHint: false,
    });
    expect(tool._meta?.securitySchemes).toEqual([{ type: "oauth2", scopes: ["blog:write"] }]);
  });

  it.each([
    ["list_posts", [], []],
    ["get_post", ["postId"], []],
    ["check_post", ["postId"], []],
    ["list_products", [], []],
    ["create_draft", ["id", "kind", "title", "body"], ["excerpt", "tags"]],
    ["save_draft", ["postId", "expectedRevision", "title", "excerpt", "body", "tags"], []],
    [
      "propose_edit",
      ["postId", "baseRevision", "title", "excerpt", "body", "tags", "note"],
      ["commentIds"],
    ],
    ["upload_asset", ["fileName", "dataBase64"], []],
  ])("%s の引数を示し、知らない引数を許さない", async (name, required, optional) => {
    const { inputSchema } = await findTool(name);
    expect([...(inputSchema.required ?? [])].sort()).toEqual([...required].sort());
    expect(Object.keys(inputSchema.properties ?? {}).sort()).toEqual(
      [...required, ...optional].sort(),
    );
    expect(inputSchema.additionalProperties).toBe(false);
  });

  it("upload_asset の文字数の上限を示す", async () => {
    const { inputSchema } = await findTool("upload_asset");
    expect(inputSchema.properties).toMatchObject({
      fileName: { type: "string", minLength: 1, maxLength: 200 },
      dataBase64: { type: "string", minLength: 1, maxLength: 1_048_576 },
    });
  });

  it("接続時に、公開できないこととカードの書き方を伝える", () => {
    const instructions = client.getInstructions();
    expect(instructions).toContain("公開・取り下げ・削除はできません");
    expect(instructions).toContain("::card[題名](https://example.com/page)");
    expect(instructions).toContain("::ad[題名](https://example.com/item)");
    expect(instructions).toContain("::product[商品の ID]");
  });
});

describe("入力の検査", () => {
  it.each([
    ["版の無い保存", "save_draft", { postId, ...content }, "expectedRevision"],
    [
      "一部の項目だけの保存",
      "save_draft",
      { postId, expectedRevision: 1, title: "題名", body: "本文" },
      "excerpt",
    ],
    [
      "公開の指定",
      "create_draft",
      { id: postId, kind: "article", ...content, publish: true },
      "publish",
    ],
    ["UUID でない ID", "get_post", { postId: "../connections" }, "postId"],
    ["空の要約", "propose_edit", { postId, baseRevision: 1, ...content, note: "  " }, "note"],
  ])("%s を、処理する前に断る", async (_case, name, args, field) => {
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("Input validation error");
    expect(JSON.stringify(result.content)).toContain(field);
  });
});

describe("DB に届かないとき", () => {
  it("返答は決まった文だけにし、SQL と引数はログにも出さない", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await client.callTool({ name: "get_post", arguments: { postId } });
    const failure = {
      code: "unavailable",
      error: "処理できませんでした。少し待ってからやり直してください。",
    };
    expect(result).toEqual({
      content: [{ type: "text", text: JSON.stringify(failure) }],
      structuredContent: failure,
      isError: true,
    });
    expect(log.mock.calls).toEqual([["ブログの MCP で失敗しました", "DB error ECONNREFUSED"]]);
  });
});
