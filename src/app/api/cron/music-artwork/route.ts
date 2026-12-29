import { createHash, timingSafeEqual } from "node:crypto";
import { retryArtwork } from "@/features/music/retry-artwork";

export const maxDuration = 180;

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
    // 1 曲の検索で複数のサービスを順に待つ。最後の 3 曲が終わる時間を残す。
    const deadline = performance.now() + 45000;
    const total = { found: 0, missed: 0, failed: 0 };
    for (let batch = 0; batch < 4 && performance.now() < deadline; batch++) {
      const { found, missed, failed } = await retryArtwork();
      total.found += found;
      total.missed += missed;
      total.failed += failed;
      if (found + missed + failed === 0) break;
    }
    return respond({ body: total });
  } catch {
    // Drizzle のエラーは SQL の引数を持つので、中身はログに出さない
    console.error("[music] failed to retry artwork");
    return respond({ body: { error: "Unavailable" }, status: 503 });
  }
}
