import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSession } from "@/features/auth/get-session/get-session";
import { resolveBlogOwner } from "./resolve-blog-owner";

vi.mock("@/features/auth/get-session/get-session", () => ({ getSession: vi.fn() }));

function signIn({ email, emailVerified }: { email: string; emailVerified: boolean }) {
  vi.mocked(getSession).mockResolvedValue({
    user: { id: "user-1", email, emailVerified },
  } as Awaited<ReturnType<typeof getSession>>);
}

beforeEach(() => {
  vi.stubEnv("OWNER_EMAILS", "Owner@example.com");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("resolveBlogOwner", () => {
  it("メール確認済みの持ち主だけを通す", async () => {
    signIn({ email: "owner@example.com", emailVerified: true });
    expect(await resolveBlogOwner()).toEqual({
      ok: true,
      value: { type: "owner", userId: "user-1" },
    });
  });

  it("ログインしていなければ断る", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    expect(await resolveBlogOwner()).toMatchObject({ ok: false, code: "unauthenticated" });
  });

  it("持ち主のメールでも未確認なら断る", async () => {
    signIn({ email: "owner@example.com", emailVerified: false });
    expect(await resolveBlogOwner()).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("別のアカウントを断る", async () => {
    signIn({ email: "visitor@example.com", emailVerified: true });
    expect(await resolveBlogOwner()).toMatchObject({ ok: false, code: "forbidden" });
  });

  it.each(["", " , "])("OWNER_EMAILS が %j なら全員を断る", async (value) => {
    vi.stubEnv("OWNER_EMAILS", value);
    signIn({ email: "owner@example.com", emailVerified: true });
    expect(await resolveBlogOwner()).toMatchObject({ ok: false, code: "forbidden" });
  });
});
