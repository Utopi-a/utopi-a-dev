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

const views = ["now", "home", "ranking"] as const;
const RECENT_LIMIT = 20;

/**
 * 頻繁に呼ぶ画面で集計を走らせず、順位の取得で再生中を読み直さないよう、view で中身を分ける。
 * now と home は再生中と最近の記録（home は 1 件だけ）、ranking は順位、省略時はすべてを返す。
 */
export async function GET(request: Request) {
  if (!isMusicPublic()) return respond({ body: { error: "Not found" }, status: 404 });

  const { searchParams } = new URL(request.url);
  const requestedView = searchParams.get("view");
  const view = views.find((name) => name === requestedView);
  const requestedPeriod = searchParams.get("period") ?? "7d";
  const period = listeningPeriods.find(({ id }) => id === requestedPeriod)?.id;
  if (!period || (requestedView !== null && !view)) {
    return respond({ body: { error: "Invalid query" }, status: 400 });
  }

  const now = new Date();
  const allowYoutube =
    request.headers.get("cookie")?.split(/;\s*/).includes("music-youtube=1") ?? false;
  try {
    if (view === "ranking") {
      return respond({
        body: { period, ...(await queryListeningRanking({ period, now, allowYoutube })) },
      });
    }
    if (view) {
      const recentLimit = view === "home" ? 1 : RECENT_LIMIT;
      return respond({ body: await queryListeningNow({ now, allowYoutube, recentLimit }) });
    }
    const [listeningNow, ranking] = await Promise.all([
      queryListeningNow({ now, allowYoutube, recentLimit: RECENT_LIMIT }),
      queryListeningRanking({ period, now, allowYoutube }),
    ]);
    return respond({ body: { ...listeningNow, period, ...ranking } });
  } catch {
    console.error("[music] failed to load listening summary");
    return respond({ body: { error: "Unavailable" }, status: 503 });
  }
}
