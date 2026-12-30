import { exchangeCode, readOAuthForm } from "@/features/blog/mcp/grant";
import { oauthError } from "@/features/blog/mcp/oauth";
export async function POST(request: Request) {
  const form = await readOAuthForm(request);
  return form ? exchangeCode(form) : oauthError("invalid_request");
}
