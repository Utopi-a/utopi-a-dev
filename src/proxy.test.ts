// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { auth } from "@/lib/auth";
import { proxy } from "./proxy";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn() } } }));

async function visit({
  path,
  init,
}: {
  path: string;
  init?: ConstructorParameters<typeof NextRequest>[1];
}) {
  const response = await proxy(new NextRequest(`https://utopi-a.dev${path}`, init));
  const location = response.headers.get("location");
  return location ? new URL(location).searchParams.get("next") : null;
}

beforeEach(() => {
  vi.mocked(auth.api.getSession).mockResolvedValue(null);
});

describe("proxy", () => {
  it.each([
    "/lab/blog/connections?connect=abc&name=Claude%20Code",
    "/lab/blog/manage?compose=1",
    "/lab/blog/products",
  ])("未ログインの %s は、query を残してログインへ送る", async (path) => {
    expect(await visit({ path })).toBe(path);
  });

  it("帳簿の戻り先は path だけのまま", async () => {
    expect(await visit({ path: "/lab/ammo-ledger/ledger?year=2026" })).toBe(
      "/lab/ammo-ledger/ledger",
    );
  });

  it.each([
    "/blog",
    "/blog/post",
    "/lab",
    "/lab/blogs",
    "/api/blog/agent/me",
  ])("%s は送らない", async (path) => {
    expect(await visit({ path })).toBeNull();
  });

  it("ブログの Server Action は、断る理由を返せるよう素通しにする", async () => {
    const headers = { "next-action": "x" };
    expect(
      await visit({ path: "/lab/blog/manage/1", init: { method: "POST", headers } }),
    ).toBeNull();
    expect(await visit({ path: "/lab/blog/manage/1", init: { headers } })).toBe(
      "/lab/blog/manage/1",
    );
  });
});
