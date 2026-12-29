import { createHash, timingSafeEqual } from "node:crypto";
import { retryArtwork } from "@/features/music/retry-artwork";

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
    return respond({ body: await retryArtwork() });
  } catch {
    // Drizzle のエラーは SQL の引数を持つので、中身はログに出さない
    console.error("[music] failed to retry artwork");
    return respond({ body: { error: "Unavailable" }, status: 503 });
  }
}
