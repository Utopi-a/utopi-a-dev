import { z } from "zod";
import { buildListenKeys } from "@/features/music/track-identity";

const name = z.string().trim().min(1);
const youtubeCover = z.object({
  artist: name,
  title: name,
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
});

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** 画像は任意の飾りなので、設定に誤りがあっても曲の表示は止めず、その項目だけを無視する。 */
function readYoutubeVideoIds() {
  const entries = parseJson(process.env.MUSIC_YOUTUBE_COVERS || "[]");
  const videoIds = new Map<string, string>();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const { data } = youtubeCover.safeParse(entry);
    if (data) videoIds.set(buildListenKeys(data).trackKey, data.videoId);
  }
  return videoIds;
}

/** 手で指定した画像を、送られてきたリリースの画像より優先する。URL は決まった 2 つの配信元だけで組み立てる。 */
export function createArtworkUrlFinder() {
  const videoIds = readYoutubeVideoIds();
  return ({
    title,
    artist,
    releaseMbid,
  }: {
    title: string;
    artist: string;
    releaseMbid: string | null;
  }) => {
    const videoId = videoIds.get(buildListenKeys({ title, artist }).trackKey);
    if (videoId) return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    if (releaseMbid) return `https://coverartarchive.org/release/${releaseMbid}/front-250`;
    return undefined;
  };
}
