import { issueCode, readOAuthForm } from "@/features/blog/mcp/grant";
import {
  blogOrigin,
  oauthError,
  parseAuthorization,
  privateHeaders,
} from "@/features/blog/mcp/oauth";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";
export async function POST(request: Request) {
  const origin = blogOrigin();
  if (request.headers.get("origin") !== origin) return oauthError("access_denied", 403);
  const owner = await resolveBlogOwner();
  if (!owner.ok) return oauthError("access_denied", 403);
  const form = await readOAuthForm(request);
  if (!form || form.get("userId") !== owner.value.userId) return oauthError("invalid_request");
  const client = parseAuthorization(Object.fromEntries(form));
  if (!client) return oauthError("invalid_request");
  const { state, ...grant } = client;
  const target = new URL(client.redirectUri);
  target.searchParams.set("state", state);
  target.searchParams.set("iss", origin);
  if (form.get("decision") === "allow") {
    const code = await issueCode({
      ...grant,
      userId: owner.value.userId,
      canPublish: form.get("publish") === "yes",
    });
    target.searchParams.set("code", code);
  } else target.searchParams.set("error", "access_denied");
  return new Response(null, { status: 303, headers: { ...privateHeaders, Location: target.href } });
}
