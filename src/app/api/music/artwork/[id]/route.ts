import { z } from "zod";
import { findPhoneArtwork } from "@/features/music/find-phone-artwork";
import { isMusicPublic } from "@/features/music/is-music-public";

const artworkIdSchema = z.uuid();

/** 停止や非公開の後に残らないよう、どの応答も保存させない。 */
function respondError({ error, status }: { error: string; status: number }) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { data: artworkId } = artworkIdSchema.safeParse((await params).id);
  if (!isMusicPublic() || !artworkId) return respondError({ error: "Not found", status: 404 });

  try {
    const jpeg = await findPhoneArtwork({ artworkId, now: new Date() });
    if (!jpeg) return respondError({ error: "Not found", status: 404 });
    return new Response(new Uint8Array(jpeg), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "image/jpeg",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    console.error("[music] failed to load phone artwork");
    return respondError({ error: "Unavailable", status: 503 });
  }
}
