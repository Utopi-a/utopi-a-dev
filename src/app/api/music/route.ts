import { isMusicPublic } from "@/features/music/is-music-public";
import { listeningPeriods } from "@/features/music/listening-summary/listening-summary";
import {
  queryListeningNow,
  queryListeningRanking,
} from "@/features/music/listening-summary/query-listening-summary";

/** CDN に残すと、その分だけ「再生中」の期限が延びて見えるので、どの応答も保存させない。 */
function respond({ body, status = 200 }: { body: object; status?: number }) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** ?view=now は再生中と最近の記録だけを返す。頻繁に呼ぶ画面で集計を走らせないために分けている。 */
export async function GET(request: Request) {
  if (!isMusicPublic()) return respond({ body: { error: "Not found" }, status: 404 });

  const { searchParams } = new URL(request.url);
  const view = searchParams.get("view");
  const requestedPeriod = searchParams.get("period") ?? "7d";
  const period = listeningPeriods.find(({ id }) => id === requestedPeriod)?.id;
  if (!period || (view !== null && view !== "now")) {
    return respond({ body: { error: "Invalid query" }, status: 400 });
  }

  const now = new Date();
  try {
    if (view === "now") return respond({ body: await queryListeningNow({ now }) });
    const [listeningNow, ranking] = await Promise.all([
      queryListeningNow({ now }),
      queryListeningRanking({ period, now }),
    ]);
    return respond({ body: { ...listeningNow, period, ...ranking } });
  } catch {
    console.error("[music] failed to load listening summary");
    return respond({ body: { error: "Unavailable" }, status: 503 });
  }
}
