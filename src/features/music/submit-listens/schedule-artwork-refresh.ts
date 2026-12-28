import { after } from "next/server";
import { isArtworkLookupEnabled, refreshArtwork } from "@/features/music/artwork-cache";

/** 送信元を待たせず、画像の検索や保存に失敗しても受信の結果を変えないよう、応答の後に行う。 */
export function scheduleArtworkRefresh({ tracks }: Parameters<typeof refreshArtwork>[0]) {
  if (!isArtworkLookupEnabled()) return;
  after(async () => {
    try {
      await refreshArtwork({ tracks });
    } catch {
      console.error("[music] failed to refresh artwork");
    }
  });
}
