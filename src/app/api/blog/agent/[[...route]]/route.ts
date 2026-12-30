import { handle } from "hono/vercel";
import { agentApi } from "@/features/blog/agent/agent-api";

// sharp と node:crypto を使うので Node.js の実行環境で動かす
export const runtime = "nodejs";

const handler = handle(agentApi);

// PATCH と DELETE の操作は無い。Next.js の 405 ではなく、no-store の付いた 404 を返すために受ける
export { handler as DELETE, handler as GET, handler as PATCH, handler as POST, handler as PUT };
