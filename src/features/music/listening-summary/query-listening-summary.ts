import { count, desc, gt, gte, max, sql } from "drizzle-orm";
import { db } from "@/db";
import { musicListen, musicNowPlaying } from "@/db/schema/music";
import { computePeriodStart } from "@/features/music/listening-summary/compute-period-start";
import {
  type ListeningNow,
  type ListeningPeriod,
  type ListeningRanking,
  listeningPeriods,
} from "@/features/music/listening-summary/listening-summary";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

const RECENT_LIMIT = 20;
const TOP_LIMIT = 10;

const latestTitle = sql<string>`(array_agg(${musicListen.title} order by ${musicListen.listenedAt} desc))[1]`;
const latestArtist = sql<string>`(array_agg(${musicListen.artist} order by ${musicListen.listenedAt} desc))[1]`;

export async function queryListeningNow({ now }: { now: Date }): Promise<ListeningNow> {
  const [[playing], recent] = await Promise.all([
    db
      .select({
        title: musicNowPlaying.title,
        artist: musicNowPlaying.artist,
        expiresAt: musicNowPlaying.expiresAt,
      })
      .from(musicNowPlaying)
      .where(gt(musicNowPlaying.expiresAt, now))
      .limit(1),
    db
      .select({
        title: musicListen.title,
        artist: musicListen.artist,
        listenedAt: musicListen.listenedAt,
      })
      .from(musicListen)
      .orderBy(desc(musicListen.listenedAt), desc(musicListen.trackKey))
      .limit(RECENT_LIMIT),
  ]);

  return {
    nowPlaying: playing
      ? {
          title: playing.title,
          artist: playing.artist,
          expiresInMs: playing.expiresAt.getTime() - now.getTime(),
        }
      : null,
    recent: recent.map(({ title, artist, listenedAt }) => ({
      title,
      artist,
      listenedOn: getTokyoIsoDate({ now: listenedAt }),
    })),
  };
}

export async function queryListeningRanking({
  period,
  now,
}: {
  period: ListeningPeriod;
  now: Date;
}): Promise<ListeningRanking> {
  const days = listeningPeriods.find(({ id }) => id === period)?.days;
  const inPeriod = days
    ? gte(musicListen.listenedAt, computePeriodStart({ now, days }))
    : undefined;

  const [topTracks, topArtists] = await Promise.all([
    db
      .select({ title: latestTitle, artist: latestArtist, count: count() })
      .from(musicListen)
      .where(inPeriod)
      .groupBy(musicListen.trackKey)
      .orderBy(desc(count()), desc(max(musicListen.listenedAt)), musicListen.trackKey)
      .limit(TOP_LIMIT),
    db
      .select({ artist: latestArtist, count: count() })
      .from(musicListen)
      .where(inPeriod)
      .groupBy(musicListen.artistKey)
      .orderBy(desc(count()), desc(max(musicListen.listenedAt)), musicListen.artistKey)
      .limit(TOP_LIMIT),
  ]);
  return { topTracks, topArtists };
}
