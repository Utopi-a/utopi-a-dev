import { count, desc, eq, gt, gte, inArray, max, type SQL, sql, sum } from "drizzle-orm";
import { db } from "@/db";
import { musicListen, musicNowPlaying, musicTrackWork } from "@/db/schema/music";
import { findCachedArtworkUrls } from "@/features/music/artwork-cache";
import { hasCoverLabel } from "@/features/music/cover-label";
import { computePeriodStart } from "@/features/music/listening-summary/compute-period-start";
import {
  type ListeningNow,
  type ListeningPeriod,
  type ListeningRanking,
  listeningPeriods,
} from "@/features/music/listening-summary/listening-summary";
import { computeCurrentPositionMs } from "@/features/music/live-playback";
import { createArtworkUrlFinder } from "@/features/music/track-artwork";
import { buildListenKeys, cleanTrackTitle } from "@/features/music/track-identity";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

const RECENT_LIMIT = 20;
const TOP_LIMIT = 10;

const latestTitle = sql<string>`(array_agg(${musicListen.title} order by ${musicListen.listenedAt} desc))[1]`;
const latestArtist = sql<string>`(array_agg(${musicListen.artist} order by ${musicListen.listenedAt} desc))[1]`;
const latestReleaseMbid = sql<
  string | null
>`(array_agg(${musicListen.releaseMbid} order by ${musicListen.listenedAt} desc) filter (where ${musicListen.releaseMbid} is not null))[1]`;

type StoredTrack = {
  trackKey: string;
  title: string;
  artist: string;
  releaseMbid: string | null;
};

async function findTrackWorks({ trackKeys }: { trackKeys: string[] }) {
  if (trackKeys.length === 0) return new Map<string, typeof musicTrackWork.$inferSelect>();
  const works = await db
    .select()
    .from(musicTrackWork)
    .where(inArray(musicTrackWork.trackKey, trackKeys));
  return new Map(works.map((work) => [work.trackKey, work]));
}

async function createPublicTrackBuilder({ tracks, now }: { tracks: StoredTrack[]; now: Date }) {
  const trackKeys = [...new Set(tracks.map(({ trackKey }) => trackKey))];
  const [works, cachedArtworkUrls] = await Promise.all([
    findTrackWorks({ trackKeys }),
    findCachedArtworkUrls({ trackKeys, now }),
  ]);
  const findArtworkUrl = createArtworkUrlFinder();

  const describeCover = ({ trackKey, title }: { trackKey: string; title: string }) => {
    const work = works.get(trackKey);
    if (!work) return hasCoverLabel(title) ? { cover: null } : {};
    if (!work.isCover) return {};
    return { cover: { originalTitle: work.originalTitle, originalArtist: work.originalArtist } };
  };

  return (track: StoredTrack) => {
    const title = cleanTrackTitle(track);
    return {
      title,
      artist: track.artist,
      artworkUrl: findArtworkUrl(track) ?? cachedArtworkUrls.get(track.trackKey),
      ...describeCover({ trackKey: track.trackKey, title }),
    };
  };
}

function describePlayback({
  playing: { positionMs, durationMs, playbackSpeed: speed, expiresAt },
  now,
}: {
  playing: Pick<
    typeof musicNowPlaying.$inferSelect,
    "positionMs" | "durationMs" | "playbackSpeed" | "expiresAt"
  >;
  now: Date;
}) {
  if (speed === null) return {};
  return {
    playback: {
      positionMs:
        positionMs === null
          ? null
          : computeCurrentPositionMs({ positionMs, durationMs, speed, expiresAt, now }),
      durationMs,
      speed,
    },
  };
}

export async function queryListeningNow({ now }: { now: Date }): Promise<ListeningNow> {
  const [[current], recent] = await Promise.all([
    db
      .select({
        title: musicNowPlaying.title,
        artist: musicNowPlaying.artist,
        releaseMbid: musicNowPlaying.releaseMbid,
        durationMs: musicNowPlaying.durationMs,
        positionMs: musicNowPlaying.positionMs,
        playbackSpeed: musicNowPlaying.playbackSpeed,
        expiresAt: musicNowPlaying.expiresAt,
      })
      .from(musicNowPlaying)
      .where(gt(musicNowPlaying.expiresAt, now))
      .limit(1),
    db
      .select({
        trackKey: musicListen.trackKey,
        title: musicListen.title,
        artist: musicListen.artist,
        releaseMbid: musicListen.releaseMbid,
        listenedAt: musicListen.listenedAt,
      })
      .from(musicListen)
      .orderBy(desc(musicListen.listenedAt), desc(musicListen.trackKey))
      .limit(RECENT_LIMIT),
  ]);

  const playing = current && { ...current, trackKey: buildListenKeys(current).trackKey };
  const toPublicTrack = await createPublicTrackBuilder({
    tracks: playing ? [playing, ...recent] : recent,
    now,
  });
  return {
    nowPlaying: playing
      ? {
          ...toPublicTrack(playing),
          expiresInMs: playing.expiresAt.getTime() - now.getTime(),
          ...describePlayback({ playing, now }),
        }
      : null,
    recent: recent.map((listen) => ({
      ...toPublicTrack(listen),
      listenedOn: getTokyoIsoDate({ now: listen.listenedAt }),
    })),
  };
}

function selectRecordings({ inPeriod }: { inPeriod: SQL | undefined }) {
  return db
    .select({
      trackKey: musicListen.trackKey,
      title: latestTitle.as("latest_title"),
      artist: latestArtist.as("latest_artist"),
      releaseMbid: latestReleaseMbid.as("latest_release_mbid"),
      count: count().as("listen_count"),
      lastListenedAt: max(musicListen.listenedAt).as("last_listened_at"),
    })
    .from(musicListen)
    .where(inPeriod)
    .groupBy(musicListen.trackKey);
}

function selectTopWorks({ inPeriod }: { inPeriod: SQL | undefined }) {
  const recording = selectRecordings({ inPeriod }).as("recording");
  const workKey = sql`coalesce(${musicTrackWork.workKey}, ${recording.trackKey})`;
  // 曲名・アーティスト・画像が別々の録音から混ざらないよう、どの列も同じ順で先頭を取る
  const latest = <T>(column: SQL.Aliased<T> | typeof recording.trackKey) =>
    sql<T>`(array_agg(${column} order by ${recording.lastListenedAt} desc, ${recording.trackKey} desc))[1]`;
  const listenCount = sum(recording.count).mapWith(Number);

  return db
    .select({
      trackKey: latest<string>(recording.trackKey),
      title: latest(recording.title),
      artist: latest(recording.artist),
      releaseMbid: latest(recording.releaseMbid),
      count: listenCount,
      recordingCount: count(),
    })
    .from(recording)
    .leftJoin(musicTrackWork, eq(musicTrackWork.trackKey, recording.trackKey))
    .groupBy(workKey)
    .orderBy(desc(listenCount), desc(max(recording.lastListenedAt)), workKey)
    .limit(TOP_LIMIT);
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

  const [topTracks, topWorks, topArtists] = await Promise.all([
    selectRecordings({ inPeriod })
      .orderBy(desc(count()), desc(max(musicListen.listenedAt)), musicListen.trackKey)
      .limit(TOP_LIMIT),
    selectTopWorks({ inPeriod }),
    db
      .select({ artist: latestArtist, count: count() })
      .from(musicListen)
      .where(inPeriod)
      .groupBy(musicListen.artistKey)
      .orderBy(desc(count()), desc(max(musicListen.listenedAt)), musicListen.artistKey)
      .limit(TOP_LIMIT),
  ]);
  const toPublicTrack = await createPublicTrackBuilder({
    tracks: [...topTracks, ...topWorks],
    now,
  });
  return {
    topTracks: topTracks.map((track) => ({ ...toPublicTrack(track), count: track.count })),
    topWorks: topWorks.map((work) => ({
      ...toPublicTrack(work),
      count: work.count,
      recordingCount: work.recordingCount,
    })),
    topArtists,
  };
}
