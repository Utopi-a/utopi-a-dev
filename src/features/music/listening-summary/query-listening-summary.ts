import { and, count, desc, eq, gt, gte, max, type SQLWrapper, sql, sum } from "drizzle-orm";
import { alias, unionAll } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { musicArtwork, musicListen, musicNowPlaying, musicTrackWork } from "@/db/schema/music";
import { hasCoverLabel } from "@/features/music/cover-label";
import { buildPhoneArtworkUrl } from "@/features/music/find-phone-artwork";
import { findTrackVideo } from "@/features/music/find-track-video";
import { computePeriodStart } from "@/features/music/listening-summary/compute-period-start";
import {
  type ListeningNow,
  type ListeningPeriod,
  type ListeningRanking,
  listeningPeriods,
} from "@/features/music/listening-summary/listening-summary";
import { computeCurrentPositionMs } from "@/features/music/live-playback";
import { createArtworkUrlFinder } from "@/features/music/track-artwork";
import { buildListenKeys, cleanArtistName, cleanTrackTitle } from "@/features/music/track-identity";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

const TOP_LIMIT = 10;

function selectLiveArtwork({ now }: { now: Date }) {
  return db
    .select({ trackKey: musicArtwork.trackKey, url: musicArtwork.url })
    .from(musicArtwork)
    .where(gt(musicArtwork.expiresAt, now))
    .as("live_artwork");
}

type Work = Pick<
  typeof musicTrackWork.$inferSelect,
  "isCover" | "originalTitle" | "originalArtist"
> | null;

type StoredTrack = {
  title: string;
  artist: string;
  releaseMbid: string | null;
  work: Work;
  artwork: { url: string | null } | null;
};

function describeCover({ work, title }: { work: Work; title: string }) {
  if (!work) return hasCoverLabel(title) ? { cover: null } : {};
  if (!work.isCover) return {};
  return {
    cover: {
      originalTitle: work.originalTitle,
      originalArtist: cleanArtistName(work.originalArtist),
    },
  };
}

function createPublicTrackBuilder() {
  const findArtworkUrl = createArtworkUrlFinder();
  return (track: StoredTrack) => {
    const title = cleanTrackTitle(track);
    const artworkUrl = findArtworkUrl(track) ?? track.artwork?.url ?? undefined;
    const video = findTrackVideo({ artworkUrl });
    return {
      title,
      artist: cleanArtistName(track.artist),
      artworkUrl,
      ...(video && { video }),
      ...describeCover({ work: track.work, title }),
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

/** 再生中の曲と最近の記録は、片方しか無くても返す。どちらも無ければ 0 行になる */
function selectCurrentAndRecent({ now, recentLimit }: { now: Date; recentLimit: number }) {
  const current = db
    .select({
      title: musicNowPlaying.title,
      artist: musicNowPlaying.artist,
      releaseMbid: musicNowPlaying.releaseMbid,
      durationMs: musicNowPlaying.durationMs,
      positionMs: musicNowPlaying.positionMs,
      playbackSpeed: musicNowPlaying.playbackSpeed,
      expiresAt: musicNowPlaying.expiresAt,
      artworkId: musicNowPlaying.artworkId,
    })
    .from(musicNowPlaying)
    .where(gt(musicNowPlaying.expiresAt, now))
    .limit(1)
    .as("current");
  // 履歴が増えても主キーの索引を端から読むだけで済むよう、結合する前に件数を絞る
  const recent = db
    .select({
      trackKey: musicListen.trackKey,
      title: musicListen.title,
      artist: musicListen.artist,
      releaseMbid: musicListen.releaseMbid,
      listenedAt: musicListen.listenedAt,
    })
    .from(musicListen)
    .orderBy(desc(musicListen.listenedAt), desc(musicListen.trackKey))
    .limit(recentLimit)
    .as("recent");
  const artwork = selectLiveArtwork({ now });
  return db
    .select()
    .from(recent)
    .fullJoin(current, sql`true`)
    .leftJoin(musicTrackWork, eq(musicTrackWork.trackKey, recent.trackKey))
    .leftJoin(artwork, eq(artwork.trackKey, recent.trackKey))
    .orderBy(desc(recent.listenedAt), desc(recent.trackKey));
}

async function findTrackDetails({ trackKey, now }: { trackKey: string; now: Date }) {
  const track = db
    .select({ trackKey: sql<string>`${trackKey}::text`.as("playing_track_key") })
    .from(sql`(values (1)) as one`)
    .as("track");
  const artwork = selectLiveArtwork({ now });
  const [details] = await db
    .select()
    .from(track)
    .leftJoin(musicTrackWork, eq(musicTrackWork.trackKey, track.trackKey))
    .leftJoin(artwork, eq(artwork.trackKey, track.trackKey));
  return { work: details.music_track_work, artwork: details.live_artwork };
}

export async function queryListeningNow({
  now,
  recentLimit,
}: {
  now: Date;
  recentLimit: number;
}): Promise<ListeningNow> {
  const rows = await selectCurrentAndRecent({ now, recentLimit });
  const current = rows[0]?.current;
  const recent = rows.flatMap(
    ({ recent: listen, music_track_work: work, live_artwork: artwork }) =>
      listen ? [{ ...listen, work, artwork }] : [],
  );
  const toPublicTrack = createPublicTrackBuilder();

  const describeCurrent = async (playing: NonNullable<typeof current>) => {
    // 再生中の曲のハッシュは DB に無いので、最近の記録に同じ曲が無いときだけ引き直す
    const { trackKey } = buildListenKeys(playing);
    const { work, artwork } =
      recent.find((listen) => listen.trackKey === trackKey) ??
      (await findTrackDetails({ trackKey, now }));
    return {
      ...toPublicTrack({ ...playing, work, artwork }),
      ...(playing.artworkId && {
        artworkUrl: buildPhoneArtworkUrl({ artworkId: playing.artworkId }),
      }),
      expiresInMs: playing.expiresAt.getTime() - now.getTime(),
      ...describePlayback({ playing, now }),
    };
  };

  return {
    nowPlaying: current ? await describeCurrent(current) : null,
    recent: recent.map((listen) => ({
      ...toPublicTrack(listen),
      listenedOn: getTokyoIsoDate({ now: listen.listenedAt }),
    })),
  };
}

type RankingList = "tracks" | "works" | "artists";

/** 期間内の記録を 1 回だけ読んで録音ごとにまとめ、3 つの順位をそこから数える */
function selectRankings({ period, now }: { period: ListeningPeriod; now: Date }) {
  const days = listeningPeriods.find(({ id }) => id === period)?.days;
  const recording = db.$with("recording").as(
    db
      .select({
        trackKey: musicListen.trackKey,
        // 曲のハッシュはアーティスト名も含むので、録音の中では 1 つに決まる
        artistKey: sql<string>`min(${musicListen.artistKey})`.as("artist_key"),
        listenCount: count().as("listen_count"),
        lastListenedAt: max(musicListen.listenedAt).as("last_listened_at"),
        lastReleaseAt:
          sql`max(${musicListen.listenedAt}) filter (where ${musicListen.releaseMbid} is not null)`.as(
            "last_release_at",
          ),
      })
      .from(musicListen)
      .where(days ? gte(musicListen.listenedAt, computePeriodStart({ now, days })) : undefined)
      .groupBy(musicListen.trackKey),
  );

  const listenCount = sum(recording.listenCount).mapWith(Number);
  // 曲名・アーティスト・画像が別々の録音から混ざらないよう、代表の録音だけを選ぶ
  const latestTrackKey = sql<string>`(array_agg(${recording.trackKey} order by ${recording.lastListenedAt} desc, ${recording.trackKey} desc))[1]`;
  const rankBy = (...order: SQLWrapper[]) =>
    sql`row_number() over (order by ${sql.join(order, sql`, `)})`.mapWith(Number).as("rank");

  const topTracks = db
    .select({
      list: sql<RankingList>`'tracks'`.as("list"),
      rank: rankBy(desc(recording.listenCount), desc(recording.lastListenedAt), recording.trackKey),
      trackKey: sql<string>`${recording.trackKey}`.as("entry_track_key"),
      count: sql`${recording.listenCount}`.mapWith(Number).as("count"),
      recordingCount: sql`1`.mapWith(Number).as("recording_count"),
    })
    .from(recording)
    .orderBy(({ rank }) => rank)
    .limit(TOP_LIMIT);

  const workKey = sql`coalesce(${musicTrackWork.workKey}, ${recording.trackKey})`;
  const topWorks = db
    .select({
      list: sql<RankingList>`'works'`.as("list"),
      rank: rankBy(desc(listenCount), desc(max(recording.lastListenedAt)), workKey),
      trackKey: latestTrackKey.as("entry_track_key"),
      count: listenCount.as("count"),
      recordingCount: count().as("recording_count"),
    })
    .from(recording)
    .leftJoin(musicTrackWork, eq(musicTrackWork.trackKey, recording.trackKey))
    .groupBy(workKey)
    .orderBy(({ rank }) => rank)
    .limit(TOP_LIMIT);

  const topArtists = db
    .select({
      list: sql<RankingList>`'artists'`.as("list"),
      rank: rankBy(desc(listenCount), desc(max(recording.lastListenedAt)), recording.artistKey),
      trackKey: latestTrackKey.as("entry_track_key"),
      count: listenCount.as("count"),
      recordingCount: count().as("recording_count"),
    })
    .from(recording)
    .groupBy(recording.artistKey)
    .orderBy(({ rank }) => rank)
    .limit(TOP_LIMIT);

  const entry = unionAll(topTracks, topWorks, topArtists).as("entry");
  // 全記録を曲名ごと並べ替えずに済むよう、曲の情報は順位に残った録音だけ主キーで引く
  const latestListen = alias(musicListen, "latest_listen");
  const latestRelease = alias(musicListen, "latest_release");
  const artwork = selectLiveArtwork({ now });
  return db
    .with(recording)
    .select({
      list: entry.list,
      count: entry.count,
      recordingCount: entry.recordingCount,
      title: latestListen.title,
      artist: latestListen.artist,
      releaseMbid: latestRelease.releaseMbid,
      work: musicTrackWork,
      artwork: { url: artwork.url },
    })
    .from(entry)
    .innerJoin(recording, eq(recording.trackKey, entry.trackKey))
    .innerJoin(
      latestListen,
      and(
        eq(latestListen.listenedAt, recording.lastListenedAt),
        eq(latestListen.trackKey, recording.trackKey),
      ),
    )
    .leftJoin(
      latestRelease,
      and(
        eq(latestRelease.listenedAt, recording.lastReleaseAt),
        eq(latestRelease.trackKey, recording.trackKey),
      ),
    )
    .leftJoin(musicTrackWork, eq(musicTrackWork.trackKey, entry.trackKey))
    .leftJoin(artwork, eq(artwork.trackKey, entry.trackKey))
    .orderBy(entry.rank);
}

export async function queryListeningRanking({
  period,
  now,
}: {
  period: ListeningPeriod;
  now: Date;
}): Promise<ListeningRanking> {
  const rows = await selectRankings({ period, now });
  const toPublicTrack = createPublicTrackBuilder();
  const pick = (list: RankingList) => rows.filter((row) => row.list === list);

  return {
    topTracks: pick("tracks").map((row) => ({ ...toPublicTrack(row), count: row.count })),
    topWorks: pick("works").map((row) => ({
      ...toPublicTrack(row),
      count: row.count,
      recordingCount: row.recordingCount,
    })),
    topArtists: pick("artists").map(({ artist, count }) => ({
      artist: cleanArtistName(artist),
      count,
    })),
  };
}
