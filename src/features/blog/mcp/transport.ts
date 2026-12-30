import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { isJsonContentType } from "@modelcontextprotocol/sdk/shared/mediaType.js";
import {
  ErrorCode,
  JSONRPCMessageSchema,
  type RequestId,
  RequestIdSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { createBlogMcpServer } from "@/features/blog/mcp/tools";
import type { AgentActor } from "@/features/blog/model";
import { readLimitedJson } from "@/features/music/submit-listens/read-limited-json";

const maxJsonBytes = 1024 * 1024;
// JSON-RPC に HTTP の都合を表す番号は無いので、SDK の transport と同じ番号にそろえる
const httpErrorCode = -32000;

const withRequestIdSchema = z.object({ id: RequestIdSchema });

function respondError({
  status,
  code,
  message,
  id = null,
}: {
  status: 400 | 406 | 413 | 415;
  code: number;
  message: string;
  id?: RequestId | null;
}) {
  return Response.json({ jsonrpc: "2.0", error: { code, message }, id }, { status });
}

function acceptsMcpResponse({ request }: { request: Request }) {
  const accept = request.headers.get("accept")?.toLowerCase() ?? "";
  return accept.includes("application/json") && accept.includes("text/event-stream");
}

/** 認証と Origin の確認を済ませた POST を 1 件処理する。状態を持たず、応答は JSON で返す。 */
export async function handleMcp({
  request,
  agent,
  origin,
}: {
  request: Request;
  agent: AgentActor;
  origin: string;
}): Promise<Response> {
  // SDK も同じ確認をするが、本文を読む前に断るため先に見る
  if (!acceptsMcpResponse({ request })) {
    return respondError({
      status: 406,
      code: httpErrorCode,
      message: "Not Acceptable: Client must accept both application/json and text/event-stream",
    });
  }
  if (!isJsonContentType(request.headers.get("content-type"))) {
    return respondError({
      status: 415,
      code: httpErrorCode,
      message: "Unsupported Media Type: Content-Type must be application/json",
    });
  }

  const json = await readLimitedJson({ request, maxBytes: maxJsonBytes });
  if (!json.ok) {
    return json.code === 413
      ? respondError({ status: 413, code: httpErrorCode, message: "Payload Too Large" })
      : respondError({ status: 400, code: ErrorCode.ParseError, message: "Parse error" });
  }

  // 配列（batch）もここで断る。SDK は batch を受け付け、形の誤りを Parse error として返す
  const message = JSONRPCMessageSchema.safeParse(json.body);
  if (!message.success) {
    const identified = withRequestIdSchema.safeParse(json.body);
    return respondError({
      status: 400,
      code: ErrorCode.InvalidRequest,
      message: "Invalid Request",
      id: identified.success ? identified.data.id : null,
    });
  }

  const server = createBlogMcpServer({ agent, origin });
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request, { parsedBody: message.data });
  } finally {
    await server.close();
  }
}
