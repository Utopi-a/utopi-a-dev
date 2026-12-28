import { and, eq, gt, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { musicNowPlaying } from "@/db/schema/music";

export function buildPhoneArtworkUrl({ artworkId }: { artworkId: string }) {
  return `/api/music/artwork/${artworkId}`;
}

/** 端末から届いた再生状態が期限内の間だけ、その曲の JPEG を返す。 */
export async function findPhoneArtwork({ artworkId, now }: { artworkId: string; now: Date }) {
  const [playing] = await db
    .select({ artworkJpeg: musicNowPlaying.artworkJpeg })
    .from(musicNowPlaying)
    .where(
      and(
        eq(musicNowPlaying.artworkId, artworkId),
        isNotNull(musicNowPlaying.playbackSpeed),
        gt(musicNowPlaying.expiresAt, now),
      ),
    );
  return playing?.artworkJpeg ? Buffer.from(playing.artworkJpeg, "base64") : null;
}
