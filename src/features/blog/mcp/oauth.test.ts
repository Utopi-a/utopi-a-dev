import { describe, expect, it } from "vitest";
import { blogOrigin, clientFor, parseAuthorization } from "./oauth";

const request = {
  response_type: "code",
  state: "state",
  client_id: "https://chatgpt.com/oauth/client.json",
  redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect",
  code_challenge: "a".repeat(43),
  code_challenge_method: "S256",
  scope: "blog:write",
  resource: `${blogOrigin()}/api/blog/mcp`,
};
describe("ブログへの接続", () => {
  it.each([
    ["ChatGPT", request.client_id, request.redirect_uri],
    [
      "Claude",
      "https://claude.ai/oauth/mcp-oauth-client-metadata",
      "https://claude.ai/api/mcp/auth_callback",
    ],
  ])("%s の登録済みの戻り先だけに同意を求める", (name, client_id, redirect_uri) => {
    expect(parseAuthorization({ ...request, client_id, redirect_uri })).toMatchObject({ name });
    expect(
      parseAuthorization({ ...request, client_id: clientFor(redirect_uri)?.id, redirect_uri }),
    ).toMatchObject({ name });
  });
  it.each([
    { redirect_uri: "https://claude.ai/api/mcp/auth_callback" },
    { client_id: "https://example.org/client.json" },
    { redirect_uri: `${request.redirect_uri}?next=outside` },
    { resource: "https://example.org/api/blog/mcp" },
    { scope: "blog:write admin" },
    { code_challenge_method: "plain" },
    { code_challenge: "" },
    { response_type: "token" },
    { state: ["a", "b"] },
  ])("異なる認可要求 %j を断る", (input) => {
    expect(parseAuthorization({ ...request, ...input })).toBeNull();
  });
});
