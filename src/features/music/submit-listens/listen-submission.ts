import { z } from "zod";
import { buildListenKeys } from "@/features/music/track-identity";

const MAX_LISTENS = 1000;
// ListenBrainz と同じ下限。これより古い時刻は端末の時計の異常とみなす
const MIN_LISTENED_AT = Date.UTC(2002, 9, 1) / 1000;
const CLOCK_SKEW_SECONDS = 10 * 60;
const POSTGRES_INTEGER_MAX = 2_147_483_647;

const FALLBACK_PLAYING_MS = 10 * 60 * 1000;
const MIN_PLAYING_MS = 30 * 1000;
const MAX_PLAYING_MS = 2 * 60 * 60 * 1000;

// PostgreSQL の text には NUL を保存できない
const text = z
  .string()
  .trim()
  .max(500)
  .refine((value) => !value.includes("\0"));
export const requiredText = text.min(1);
export const milliseconds = z.number().int().min(0).max(POSTGRES_INTEGER_MAX);
const optionalText = text.nullish().transform((value) => value || null);

const trackMetadata = z
  .object({
    artist_name: requiredText,
    track_name: requiredText,
    release_name: optionalText,
    additional_info: z
      .object({
        duration_ms: milliseconds.nullish(),
        media_player: optionalText,
        // 画像にしか使わないので、形が違っても記録そのものは受け取る
        release_mbid: z.uuid().nullish().catch(null),
      })
      .nullish(),
  })
  .transform((metadata) => ({
    title: metadata.track_name,
    artist: metadata.artist_name,
    album: metadata.release_name,
    durationMs: metadata.additional_info?.duration_ms || null,
    mediaPlayer: metadata.additional_info?.media_player ?? null,
    releaseMbid: metadata.additional_info?.release_mbid ?? null,
  }));

function buildSubmissionSchema({ now }: { now: Date }) {
  const latest = Math.floor(now.getTime() / 1000) + CLOCK_SKEW_SECONDS;
  const listen = z.object({
    listened_at: z.number().int().min(MIN_LISTENED_AT).max(latest),
    track_metadata: trackMetadata,
  });
  const playing = z.object({
    listened_at: z.null().optional(),
    track_metadata: trackMetadata,
  });
  return z.discriminatedUnion("listen_type", [
    z.object({ listen_type: z.literal("playing_now"), payload: z.tuple([playing]) }),
    z.object({ listen_type: z.literal("single"), payload: z.tuple([listen]) }),
    z.object({
      listen_type: z.literal("import"),
      payload: z.array(listen).min(1).max(MAX_LISTENS),
    }),
  ]);
}

function computeExpiresAt({ now, durationMs }: { now: Date; durationMs: number | null }) {
  const playingMs = Math.min(
    Math.max(durationMs ?? FALLBACK_PLAYING_MS, MIN_PLAYING_MS),
    MAX_PLAYING_MS,
  );
  return new Date(now.getTime() + playingMs);
}

export function parseListenSubmission({ body, now }: { body: unknown; now: Date }) {
  const result = buildSubmissionSchema({ now }).safeParse(body);
  if (!result.success) return null;

  const submission = result.data;
  if (submission.listen_type === "playing_now") {
    const track = submission.payload[0].track_metadata;
    return {
      kind: "playing" as const,
      nowPlaying: {
        ...track,
        positionMs: null,
        playbackSpeed: null,
        expiresAt: computeExpiresAt({ now, durationMs: track.durationMs }),
      },
    };
  }
  return {
    kind: "listened" as const,
    listens: submission.payload.map(({ listened_at, track_metadata }) => ({
      ...track_metadata,
      ...buildListenKeys(track_metadata),
      listenedAt: new Date(listened_at * 1000),
    })),
  };
}
