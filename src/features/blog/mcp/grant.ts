import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lte } from "drizzle-orm";
import { db } from "@/db";
import { user, verification } from "@/db/schema/auth";
import { getOwnerEmails } from "@/features/auth/auth-env";
import { approveAgent } from "@/features/blog/agent/agent-tokens";
import type { OwnerActor } from "@/features/blog/model";
import {
  blogOrigin,
  codePattern,
  oauthError,
  type parseAuthorization,
  privateHeaders,
  scope,
  sha256,
} from "./oauth";

const identifier = "blog-mcp-authorization";
type Grant = Omit<NonNullable<ReturnType<typeof parseAuthorization>>, "state"> & {
  userId: string;
  canPublish: boolean;
};

export async function issueCode(grant: Grant) {
  const code = randomBytes(32).toString("base64url");
  await db
    .delete(verification)
    .where(and(eq(verification.identifier, identifier), lte(verification.expiresAt, new Date())));
  await db.insert(verification).values({
    id: `${identifier}:${sha256(code)}`,
    identifier,
    value: JSON.stringify(grant),
    expiresAt: new Date(Date.now() + 300000),
  });
  return code;
}

export async function exchangeCode(params: URLSearchParams) {
  if (params.get("grant_type") !== "authorization_code")
    return oauthError("unsupported_grant_type");
  const code = params.get("code") ?? "";
  const verifier = params.get("code_verifier") ?? "";
  if (!codePattern.test(code) || !/^[\w.~-]{43,128}$/.test(verifier))
    return oauthError("invalid_grant");
  // 同時に交換が来ても成功は一度限り。検証に失敗した場合もコードは使い捨てる。
  const [row] = await db
    .delete(verification)
    .where(
      and(
        eq(verification.id, `${identifier}:${sha256(code)}`),
        eq(verification.identifier, identifier),
        gt(verification.expiresAt, new Date()),
      ),
    )
    .returning({ value: verification.value });
  if (!row) return oauthError("invalid_grant");
  const grant = JSON.parse(row.value) as Grant;
  if (
    grant.clientId !== params.get("client_id") ||
    grant.redirectUri !== params.get("redirect_uri") ||
    grant.challenge !== sha256(verifier) ||
    grant.resource !== `${blogOrigin()}/api/blog/mcp` ||
    (params.has("resource") && grant.resource !== params.get("resource"))
  )
    return oauthError("invalid_grant");
  const [owner] = await db
    .select({ email: user.email, emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.id, grant.userId));
  if (!owner?.emailVerified || !getOwnerEmails().includes(owner.email.toLowerCase()))
    return oauthError("invalid_grant");
  const token = `mcp_${randomBytes(32).toString("base64url")}`;
  const created = await approveAgent({
    owner: { type: "owner", userId: grant.userId } as OwnerActor,
    source: "mcp",
    name: grant.name,
    canPublish: grant.canPublish,
    tokenHash: createHash("sha256").update(token).digest("hex"),
  });
  if (!created.ok) return oauthError("server_error", 500);
  return Response.json(
    {
      access_token: token,
      token_type: "Bearer",
      expires_in: Math.floor((Date.parse(created.value.expiresAt) - Date.now()) / 1000),
      scope,
    },
    { headers: privateHeaders },
  );
}

export async function readOAuthForm(request: Request) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
    "application/x-www-form-urlencoded"
  )
    return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 32768) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const form = new URLSearchParams(Buffer.concat(chunks).toString());
  return new Set(form.keys()).size === form.size ? form : null;
}
