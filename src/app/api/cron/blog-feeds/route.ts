import { createHash, timingSafeEqual } from "node:crypto";
import { refreshExternalPosts } from "@/features/blog/external-posts/external-posts";

export const maxDuration = 60;

function respond({ body, status = 200 }: { body: object; status?: number }) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest();
}

/** Vercel Cron は CRON_SECRET を Bearer トークンとして送る。 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return respond({ body: { error: "Cron is not configured" }, status: 503 });
  const authorization = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(sha256(authorization), sha256(`Bearer ${secret}`))) {
    return respond({ body: { error: "Unauthorized" }, status: 401 });
  }

  try {
    return respond({ body: { feeds: await refreshExternalPosts() } });
  } catch {
    // Drizzle のエラーは SQL の引数を持つので、中身はログに出さない
    console.error("[blog] failed to refresh external posts");
    return respond({ body: { error: "Unavailable" }, status: 503 });
  }
}
