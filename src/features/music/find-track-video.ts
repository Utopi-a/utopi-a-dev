import type { Track } from "@/features/music/listening-summary/listening-summary";
import { findNicoVideoId } from "@/features/music/nico-artwork";

const YOUTUBE_THUMBNAIL_URL = /^https:\/\/i\.ytimg\.com\/vi\/([A-Za-z0-9_-]{11})\/hqdefault\.jpg$/;

/** 同じ曲と確かめて選んだ画像の URL から、元の動画を求める。動画の画像でなければ undefined。 */
export function findTrackVideo({ artworkUrl }: { artworkUrl: string | undefined }): Track["video"] {
  if (!artworkUrl) return undefined;
  const youtubeId = YOUTUBE_THUMBNAIL_URL.exec(artworkUrl)?.[1];
  if (youtubeId) return { provider: "youtube", id: youtubeId };
  const nicoId = findNicoVideoId({ thumbnailUrl: artworkUrl });
  return nicoId ? { provider: "niconico", id: nicoId } : undefined;
}
