import { eq } from "drizzle-orm";
import { db } from "@/db";
import { musicNowPlaying } from "@/db/schema/music";
import { findMusicAuthorizationError } from "@/features/music/submit-listens/authorize-music-request";

function stopResponse({ code, error = null }: { code: number; error?: string | null }) {
  return Response.json(
    { status: error === null ? "ok" : "error", code, error },
    { status: code, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * Pano Scrobbler は停止も一時停止も送らないので、端末側の自動化などから明示的に呼ぶ。
 * 非公開の間も受信は続くため、消し残しが再公開後に出ないよう MUSIC_PUBLIC によらず受け付ける。
 */
export async function POST(request: Request) {
  const authorizationError = findMusicAuthorizationError({ request });
  if (authorizationError) return stopResponse(authorizationError);

  try {
    await db.delete(musicNowPlaying).where(eq(musicNowPlaying.id, "current"));
  } catch {
    console.error("[music] failed to clear now playing");
    return stopResponse({ code: 503, error: "Storage unavailable" });
  }
  return stopResponse({ code: 200 });
}
