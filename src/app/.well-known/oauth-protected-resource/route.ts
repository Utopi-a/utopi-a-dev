import { blogOrigin, scope } from "@/features/blog/mcp/oauth";
export function GET() {
  const origin = blogOrigin();
  return Response.json(
    {
      resource: `${origin}/api/blog/mcp`,
      authorization_servers: [origin],
      scopes_supported: [scope],
      bearer_methods_supported: ["header"],
    },
    { headers: { "Access-Control-Allow-Origin": "*" } },
  );
}
