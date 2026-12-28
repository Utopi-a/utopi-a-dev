import { z } from "zod";
import { isArtworkLookupEnabled } from "@/features/music/artwork-cache";
import { LIVE_PLAYBACK_TTL_MS } from "@/features/music/live-playback";
import { findMusicAuthorizationError } from "@/features/music/submit-listens/authorize-music-request";
import { milliseconds, requiredText } from "@/features/music/submit-listens/listen-submission";
import { readLimitedJson } from "@/features/music/submit-listens/read-limited-json";
import { saveNowPlaying } from "@/features/music/submit-listens/save-now-playing";
import { scheduleArtworkRefresh } from "@/features/music/submit-listens/schedule-artwork-refresh";
import { createArtworkUrlFinder } from "@/features/music/track-artwork";
import { buildListenKeys } from "@/features/music/track-identity";

const MAX_BODY_BYTES = 16 * 1024;

const playbackSubmission = z.object({
  title: requiredText,
  artist: requiredText,
  // 長さの分からない曲を 0 で送るアプリがある
  durationMs: milliseconds.nullable().transform((value) => value || null),
  positionMs: milliseconds.nullable(),
  speed: z.number().min(0.1).max(8),
});

function playbackResponse({ code, error = null }: { code: number; error?: string | null }) {
  return Response.json(
    { status: error === null ? "ok" : "error", code, error },
    { status: code, headers: { "Cache-Control": "no-store" } },
  );
}

export async function submitPlayback({ request }: { request: Request }) {
  const authorizationError = findMusicAuthorizationError({ request });
  if (authorizationError) return playbackResponse(authorizationError);

  const json = await readLimitedJson({ request, maxBytes: MAX_BODY_BYTES });
  if (!json.ok) return playbackResponse(json);

  const submission = playbackSubmission.safeParse(json.body);
  if (!submission.success)
    return playbackResponse({ code: 400, error: "Invalid playback payload" });

  const now = new Date();
  const { speed, ...track } = submission.data;
  const nowPlaying = {
    ...track,
    playbackSpeed: speed,
    // 前の行の値が残らないよう、届かない項目も空で上書きする
    album: null,
    mediaPlayer: null,
    releaseMbid: null,
    expiresAt: new Date(now.getTime() + LIVE_PLAYBACK_TTL_MS),
  };
  const artworkTrackKey =
    isArtworkLookupEnabled() && !createArtworkUrlFinder()(nowPlaying)
      ? buildListenKeys(nowPlaying).trackKey
      : undefined;
  let isArtworkCached: boolean;
  try {
    isArtworkCached = await saveNowPlaying({ nowPlaying, now, artworkTrackKey }).catch((error) => {
      if (!artworkTrackKey) throw error;
      // 画像の保存先だけが使えないときも、再生状態は保存する
      return saveNowPlaying({ nowPlaying, now });
    });
  } catch {
    // Drizzle のエラーは曲名を含む SQL の引数を持つので、中身はログに出さない
    console.error("[music] failed to save playback");
    return playbackResponse({ code: 503, error: "Storage unavailable" });
  }
  if (artworkTrackKey && !isArtworkCached) scheduleArtworkRefresh({ tracks: [nowPlaying] });
  return playbackResponse({ code: 200 });
}
