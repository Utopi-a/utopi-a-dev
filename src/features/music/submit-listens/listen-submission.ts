import { createHash } from "node:crypto";
import { z } from "zod";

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
const requiredText = text.min(1);
const optionalText = text.nullish().transform((value) => value || null);

const trackMetadata = z
  .object({
    artist_name: requiredText,
    track_name: requiredText,
    release_name: optionalText,
    additional_info: z
      .object({
        duration_ms: z.number().int().min(0).max(POSTGRES_INTEGER_MAX).nullish(),
        media_player: optionalText,
      })
      .nullish(),
  })
  .transform((metadata) => ({
    title: metadata.track_name,
    artist: metadata.artist_name,
    album: metadata.release_name,
    durationMs: metadata.additional_info?.duration_ms || null,
    mediaPlayer: metadata.additional_info?.media_player ?? null,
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

function normalizeName(name: string) {
  return name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

function hashKey(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

/** 大文字小文字・全角半角・空白の違いだけをそろえる。「(Live)」などの版の表記は別の曲として残す。 */
function buildListenKeys({ artist, title }: { artist: string; title: string }) {
  const artistName = normalizeName(artist);
  return {
    artistKey: hashKey(artistName),
    trackKey: hashKey(`${artistName}\n${normalizeName(title)}`),
  };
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
