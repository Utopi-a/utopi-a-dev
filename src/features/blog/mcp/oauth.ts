import { createHash } from "node:crypto";
import { z } from "zod";
import { siteMetadataConfig } from "@/features/portfolio/site-metadata";

export function blogOrigin() {
  const site = siteMetadataConfig.siteUrl;
  const url = new URL(process.env.BETTER_AUTH_URL || site);
  return ["localhost", "127.0.0.1"].includes(url.hostname) ? url.origin : site;
}

export const scope = "blog:write";
export const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

export function oauthError(error: string, status = 400) {
  return Response.json({ error }, { status, headers: privateHeaders });
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

// 両社の公開クライアント情報にある戻り先だけを受け付け、任意の client_id を取得しに行かない。
export function clientFor(redirect: string) {
  const id = `blog-${sha256(redirect)}`;
  if (redirect === "https://claude.ai/api/mcp/auth_callback") {
    return { name: "Claude", id, metadata: "https://claude.ai/oauth/mcp-oauth-client-metadata" };
  }
  if (redirect === "https://chatgpt.com/connector_platform_oauth_redirect") {
    return { name: "ChatGPT", id, metadata: "https://chatgpt.com/oauth/client.json" };
  }
  if (/^https:\/\/chatgpt\.com\/connector\/oauth\/[\w-]{1,160}$/.test(redirect)) {
    return { name: "ChatGPT", id, metadata: null };
  }
  return null;
}

export const codePattern = /^[\w-]{43}$/;
const authorization = z.object({
  response_type: z.literal("code"),
  client_id: z.string().min(1),
  redirect_uri: z.string(),
  code_challenge: z.string().regex(codePattern),
  code_challenge_method: z.literal("S256"),
  state: z.string().min(1).max(4096),
  resource: z.string().optional(),
  scope: z.literal(scope).optional(),
});

export function parseAuthorization(input: unknown) {
  const parsed = authorization.safeParse(input);
  if (!parsed.success) return null;
  const { client_id, redirect_uri, code_challenge, state, resource } = parsed.data;
  const client = clientFor(redirect_uri);
  if (!client || (client_id !== client.id && client_id !== client.metadata)) return null;
  const audience = `${blogOrigin()}/api/blog/mcp`;
  if (resource !== undefined && resource !== audience) return null;
  return {
    name: client.name,
    clientId: client_id,
    redirectUri: redirect_uri,
    challenge: code_challenge,
    state,
    resource: audience,
  };
}
