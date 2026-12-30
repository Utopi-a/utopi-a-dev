import { blogOrigin, scope } from "@/features/blog/mcp/oauth";
export function GET() {
  const issuer = blogOrigin();
  return Response.json(
    {
      issuer,
      authorization_endpoint: `${issuer}/lab/blog/authorize`,
      token_endpoint: `${issuer}/api/blog/oauth/token`,
      registration_endpoint: `${issuer}/api/blog/oauth/register`,
      token_endpoint_auth_methods_supported: ["none"],
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: true,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: [scope],
    },
    { headers: { "Access-Control-Allow-Origin": "*" } },
  );
}
