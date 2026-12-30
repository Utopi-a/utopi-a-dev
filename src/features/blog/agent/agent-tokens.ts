import { createHash } from "node:crypto";
import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { user } from "@/db/schema/auth";
import { blogAgentToken } from "@/db/schema/blog";
import { getOwnerEmails } from "@/features/auth/auth-env";
import { connectionRequestSchema } from "@/features/blog/agent/connection-request";
import type { AgentActor, BlogFailure, BlogResult, OwnerActor } from "@/features/blog/model";

const connectionLifetimeMs = 90 * 24 * 60 * 60 * 1000;
const lastUsedIntervalMs = 5 * 60 * 1000;
// 32 byte の base64url
const bearerPattern = /^Bearer ([A-Za-z0-9_-]{43})$/;

export type AgentConnection = {
  id: string;
  name: string;
  createdAt: string;
  expiresAt: string;
  canPublish: boolean;
  lastUsedAt: string | null;
};

const invalidConnection: BlogFailure = {
  ok: false,
  code: "unauthenticated",
  error: "接続が許可されていないか、無効になっています。",
};

function toConnection({ row }: { row: typeof blogAgentToken.$inferSelect }): AgentConnection {
  return {
    id: row.id,
    name: row.name,
    canPublish: row.canPublish,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  };
}

/** 期限切れ・取り消し済み・持ち主でなくなった接続は通さない。 */
export async function resolveBlogAgent({
  request,
}: {
  request: Request;
}): Promise<BlogResult<AgentActor>> {
  return resolveConnection({ request, source: "cli" });
}

export function resolveBlogMcpAgent({ request }: { request: Request }) {
  return resolveConnection({ request, source: "mcp" });
}

async function resolveConnection({
  request,
  source,
}: {
  request: Request;
  source: "cli" | "mcp";
}): Promise<BlogResult<AgentActor>> {
  const pattern = source === "mcp" ? /^Bearer (mcp_[A-Za-z0-9_-]{43})$/i : bearerPattern;
  const token = pattern.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return invalidConnection;

  const hash = (source === "mcp" ? "mcp:" : "") + createHash("sha256").update(token).digest("hex");
  const [row] = await db
    .select({
      id: blogAgentToken.id,
      canPublish: blogAgentToken.canPublish,
      userId: blogAgentToken.userId,
      expiresAt: blogAgentToken.expiresAt,
      revokedAt: blogAgentToken.revokedAt,
      email: user.email,
      emailVerified: user.emailVerified,
    })
    .from(blogAgentToken)
    .innerJoin(user, eq(user.id, blogAgentToken.userId))
    .where(eq(blogAgentToken.tokenHash, hash));
  const now = new Date();
  if (!row || row.revokedAt || row.expiresAt <= now) return invalidConnection;
  if (!row.emailVerified || !getOwnerEmails().includes(row.email.toLowerCase())) {
    return {
      ok: false,
      code: "forbidden",
      error: "接続を許可したアカウントは、今はブログを管理できません。",
    };
  }

  await db
    .update(blogAgentToken)
    .set({ lastUsedAt: now })
    .where(
      and(
        eq(blogAgentToken.id, row.id),
        or(
          isNull(blogAgentToken.lastUsedAt),
          lt(blogAgentToken.lastUsedAt, new Date(now.getTime() - lastUsedIntervalMs)),
        ),
      ),
    );
  return {
    ok: true,
    value: {
      type: "agent",
      userId: row.userId,
      tokenId: row.id,
      ...(row.canPublish && { canPublish: true }),
    } as AgentActor,
  };
}

/** CLI または OAuth で発行したトークンのハッシュに、持ち主が選んだ権限を結び付ける。 */
export async function approveAgent({
  owner,
  tokenHash,
  name,
  canPublish = false,
  source = "cli",
}: {
  owner: OwnerActor;
  tokenHash: string;
  canPublish?: boolean;
  source?: "mcp" | "cli";
  name: string;
}): Promise<BlogResult<AgentConnection>> {
  const parsed = connectionRequestSchema.safeParse({ tokenHash, name });
  if (!parsed.success) {
    return { ok: false, code: "invalid", error: "接続の URL が正しくありません。" };
  }
  // CLI と MCP を区別し、URL から渡されたハッシュや表示名で公開権限を指定できないようにする。
  const hash = (source === "mcp" ? "mcp:" : "") + parsed.data.tokenHash;

  const now = new Date();
  const [created] = await db
    .insert(blogAgentToken)
    .values({
      id: crypto.randomUUID(),
      userId: owner.userId,
      name: parsed.data.name,
      tokenHash: hash,
      canPublish,
      createdAt: now,
      expiresAt: new Date(now.getTime() + connectionLifetimeMs),
    })
    .onConflictDoNothing({ target: blogAgentToken.tokenHash })
    .returning();
  if (created) return { ok: true, value: toConnection({ row: created }) };

  // 許可のボタンの二度押しは成功にし、取り消した接続は同じ URL で復活させない
  const [existing] = await db
    .select()
    .from(blogAgentToken)
    .where(
      and(
        eq(blogAgentToken.tokenHash, hash),
        eq(blogAgentToken.canPublish, canPublish),
        eq(blogAgentToken.userId, owner.userId),
      ),
    );
  if (!existing || existing.revokedAt || existing.expiresAt <= now) {
    return {
      ok: false,
      code: "conflict",
      error: "この URL はもう使えません。端末で login をやり直してください。",
    };
  }
  return { ok: true, value: toConnection({ row: existing }) };
}

export async function listAgentConnections({
  owner,
}: {
  owner: OwnerActor;
}): Promise<AgentConnection[]> {
  const rows = await db
    .select()
    .from(blogAgentToken)
    .where(and(eq(blogAgentToken.userId, owner.userId), isNull(blogAgentToken.revokedAt)))
    .orderBy(desc(blogAgentToken.createdAt));
  return rows.map((row) => toConnection({ row }));
}

export async function revokeAgent({
  owner,
  tokenId,
}: {
  owner: OwnerActor;
  tokenId: string;
}): Promise<BlogResult<null>> {
  const ownConnection = and(
    eq(blogAgentToken.id, tokenId),
    eq(blogAgentToken.userId, owner.userId),
  );
  const [revoked] = await db
    .update(blogAgentToken)
    .set({ revokedAt: new Date() })
    .where(and(ownConnection, isNull(blogAgentToken.revokedAt)))
    .returning({ id: blogAgentToken.id });
  if (revoked) return { ok: true, value: null };
  const [existing] = await db
    .select({ id: blogAgentToken.id })
    .from(blogAgentToken)
    .where(ownConnection);
  return existing
    ? { ok: true, value: null }
    : { ok: false, code: "not-found", error: "接続が見つかりません。" };
}
