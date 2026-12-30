import { resolveBlogMcpAgent } from "@/features/blog/agent/agent-tokens";
import { blogOrigin, oauthError, privateHeaders, scope } from "@/features/blog/mcp/oauth";
import { handleMcp } from "@/features/blog/mcp/transport";

export async function POST(request: Request) {
  const origin = blogOrigin();
  const caller = request.headers.get("origin");
  if (caller !== null && ![origin, "https://chatgpt.com", "https://claude.ai"].includes(caller))
    return oauthError("invalid_origin", 403);
  const agent = await resolveBlogMcpAgent({ request });
  if (!agent.ok) {
    if (agent.code === "forbidden") return oauthError("access_denied", 403);
    return Response.json(
      { error: "invalid_token" },
      {
        status: 401,
        headers: {
          ...privateHeaders,
          "WWW-Authenticate":
            'Bearer resource_metadata="' +
            origin +
            '/.well-known/oauth-protected-resource/api/blog/mcp", scope="' +
            scope +
            '"',
        },
      },
    );
  }
  const response = await handleMcp({ request, origin, agent: agent.value });
  response.headers.set("Cache-Control", privateHeaders["Cache-Control"]);
  return response;
}
