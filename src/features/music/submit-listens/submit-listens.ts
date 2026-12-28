import { after } from "next/server";
import { db } from "@/db";
import { musicListen, musicNowPlaying } from "@/db/schema/music";
import { isArtworkLookupEnabled, refreshArtwork } from "@/features/music/artwork-cache";
import { findMusicAuthorizationError } from "@/features/music/submit-listens/authorize-music-request";
import { parseListenSubmission } from "@/features/music/submit-listens/listen-submission";
import { readLimitedJson } from "@/features/music/submit-listens/read-limited-json";

const MAX_BODY_BYTES = 1024 * 1024;
const NOW_PLAYING_ID = "current";

/** Pano Scrobbler は 4 つの項目がそろった応答を読むので、使わない項目も null で返す。 */
function submitResponse({ code, error = null }: { code: number; error?: string | null }) {
  return Response.json(
    { status: error === null ? "ok" : "error", code, error, recording_msid: null },
    { status: code, headers: { "Cache-Control": "no-store" } },
  );
}

/** 送信元を待たせず、画像の検索や保存に失敗しても受信の結果を変えないよう、応答の後に行う。 */
function scheduleArtworkRefresh({ tracks }: Parameters<typeof refreshArtwork>[0]) {
  if (!isArtworkLookupEnabled()) return;
  after(async () => {
    try {
      await refreshArtwork({ tracks });
    } catch {
      console.error("[music] failed to refresh artwork");
    }
  });
}

export async function submitListens({ request }: { request: Request }) {
  const authorizationError = findMusicAuthorizationError({ request });
  if (authorizationError) return submitResponse(authorizationError);

  const json = await readLimitedJson({ request, maxBytes: MAX_BODY_BYTES });
  if (!json.ok) return submitResponse(json);

  const submission = parseListenSubmission({ body: json.body, now: new Date() });
  if (!submission) return submitResponse({ code: 400, error: "Invalid listen payload" });

  try {
    if (submission.kind === "playing") {
      await db
        .insert(musicNowPlaying)
        .values({ id: NOW_PLAYING_ID, ...submission.nowPlaying })
        .onConflictDoUpdate({ target: musicNowPlaying.id, set: submission.nowPlaying });
    } else {
      // 1 文の INSERT なので、途中で失敗しても一部だけが残ることはない
      await db.insert(musicListen).values(submission.listens).onConflictDoNothing();
    }
  } catch {
    // Drizzle のエラーは曲名を含む SQL の引数を持つので、中身はログに出さない
    console.error("[music] failed to save listens");
    return submitResponse({ code: 503, error: "Storage unavailable" });
  }
  scheduleArtworkRefresh({
    tracks: submission.kind === "playing" ? [submission.nowPlaying] : submission.listens,
  });
  return submitResponse({ code: 200 });
}
