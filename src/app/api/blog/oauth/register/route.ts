import { z } from "zod";
import { clientFor, oauthError, privateHeaders, scope } from "@/features/blog/mcp/oauth";
import { readLimitedJson } from "@/features/music/submit-listens/read-limited-json";

const registration = z.object({
  redirect_uris: z.tuple([z.string()]),
  token_endpoint_auth_method: z.literal("none").optional(),
});
export async function POST(request: Request) {
  const body = await readLimitedJson({ request, maxBytes: 16384 });
  const parsed = registration.safeParse(body.ok ? body.body : null);
  if (!parsed.success) return oauthError("invalid_client_metadata");
  const client = clientFor(parsed.data.redirect_uris[0]);
  if (!client) return oauthError("invalid_redirect_uri");
  return Response.json(
    {
      client_id: client.id,
      client_name: client.name,
      redirect_uris: parsed.data.redirect_uris,
      scope,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code"],
      response_types: ["code"],
    },
    { status: 201, headers: privateHeaders },
  );
}
