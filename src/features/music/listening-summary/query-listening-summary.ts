import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  gt,
  gte,
  isNotNull,
  max,
  or,
  type SQLWrapper,
  sql,
  sum,
} from "drizzle-orm";
import { alias, unionAll } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  musicArtwork,
  musicListen,
  musicNowPlaying,
  musicTrackLocalization,
  musicTrackWork,
} from "@/db/schema/music";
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
const APPLE_ARTWORK_URL = /^https:\/\/[a-z0-9-]+\.mzstatic\.com\//;

function selectLiveArtwork({ now }: { now: Date }) {
  return db
    .select({
      trackKey: musicArtwork.trackKey,
      url: musicArtwork.url,
      itunesUrl: musicArtwork.itunesUrl,
    })
    .from(musicArtwork)
    .where(gt(musicArtwork.expiresAt, now))
    .as("live_artwork");
}

/** 照合済みの別表記に限り、画像と購入先の組が一通りなら、画像のない表記にも使う。 */
function selectSharedArtwork({ now }: { now: Date }) {
  const artwork = selectLiveArtwork({ now });
  const group = musicTrackLocalization.localizedTrackKey;
  const target = alias(musicTrackLocalization, "localized_target");
  return db
    .select({
      group,
      url: sql<string>`min(${artwork.url})`.as("shared_url"),
      itunesUrl: sql<string | null>`min(${artwork.itunesUrl})`.as("shared_itunes_url"),
    })
    .from(musicTrackLocalization)
    .leftJoin(target, eq(target.trackKey, group))
    .innerJoin(
      artwork,
      or(
        eq(artwork.trackKey, musicTrackLocalization.trackKey),
        // 日本語名に別の対応がある場合、集計キーの異なる録音の画像を混ぜない。
        and(
          eq(artwork.trackKey, group),
          sql`coalesce(${target.localizedTrackKey}, ${group}) = ${group}`,
        ),
      ),
    )
    .where(isNotNull(artwork.url))
    .groupBy(group)
    .having(sql`count(distinct (${artwork.url}, ${artwork.itunesUrl})) = 1`)
    .as("shared_artwork");
}

/** 日本語名を確認できた曲はその曲のキー、まだの曲は元のキー。同じ曲の日英の表記はここで一致する */
function selectSameTrackKey({ trackKey }: { trackKey: SQLWrapper }) {
  return sql<string>`coalesce(${musicTrackLocalization.localizedTrackKey}, ${trackKey})`;
}

/**
 * 原曲との対応を、日英どちらの表記で登録されていても引けるようにそろえる。
 * 両方に登録があるときは、同じ曲が 2 つの作品に分かれないよう、日本語の表記への登録を選ぶ。
 */
function selectWorks() {
  const original = alias(musicTrackLocalization, "original_localization");
  const sameTrackKey = selectSameTrackKey({ trackKey: musicTrackWork.trackKey });
  return db
    .selectDistinctOn([sameTrackKey], {
      sameTrackKey: sameTrackKey.as("work_same_track_key"),
      workKey: sql<string>`coalesce(${original.localizedTrackKey}, ${musicTrackWork.workKey})`.as(
        "same_work_key",
      ),
      originalTitle: sql<string>`coalesce(${original.title}, ${musicTrackWork.originalTitle})`.as(
        "work_title",
      ),
      originalArtist:
        sql<string>`coalesce(${original.artist}, ${musicTrackWork.originalArtist})`.as(
          "work_artist",
        ),
      isCover: musicTrackWork.isCover,
    })
    .from(musicTrackWork)
    .leftJoin(musicTrackLocalization, eq(musicTrackLocalization.trackKey, musicTrackWork.trackKey))
    .leftJoin(original, eq(original.trackKey, musicTrackWork.workKey))
    .orderBy(
      sameTrackKey,
      desc(sql`${musicTrackWork.trackKey} = ${sameTrackKey}`),
      musicTrackWork.trackKey,
    );
}

type Work = Pick<
  typeof musicTrackWork.$inferSelect,
  "isCover" | "originalTitle" | "originalArtist"
> | null;

type Localization = Pick<typeof musicTrackLocalization.$inferSelect, "title" | "artist"> | null;

type StoredTrack = {
  title: string;
  artist: string;
  releaseMbid: string | null;
  localization: Localization;
  work: Work;
  artwork: Pick<typeof musicArtwork.$inferSelect, "url" | "itunesUrl"> | null;
};

function describeCover({ work, titles }: { work: Work; titles: string[] }) {
  if (!work) return titles.some(hasCoverLabel) ? { cover: null } : {};
  if (!work.isCover) return {};
  return {
    cover: {
      originalTitle: work.originalTitle,
      originalArtist: cleanArtistName(work.originalArtist),
    },
  };
}

function getArtistName({ artist, localization }: Pick<StoredTrack, "artist" | "localization">) {
  return localization?.artist ?? cleanArtistName(artist);
}

/** Apple の画像は購入リンクを添えることが利用条件なので、リンクが無ければ画像も出さない。 */
function describeFoundArtwork(artwork: StoredTrack["artwork"]) {
  if (!artwork?.url) return {};
  const { url: artworkUrl, itunesUrl } = artwork;
  if (!APPLE_ARTWORK_URL.test(artworkUrl)) return { artworkUrl };
  return itunesUrl ? { artworkUrl, itunesUrl } : {};
}

function createPublicTrackBuilder(allowYoutube: boolean) {
  const findArtworkUrl = createArtworkUrlFinder();
  return (track: StoredTrack) => {
    const receivedTitle = cleanTrackTitle(track);
    const title = track.localization?.title ?? receivedTitle;
    const knownUrl = findArtworkUrl(track);
    const artwork = knownUrl ? { artworkUrl: knownUrl } : describeFoundArtwork(track.artwork);
    const video = findTrackVideo({ artworkUrl: artwork.artworkUrl });
    // 手動登録のリンクと異なり、API で見つけた動画は同意したブラウザだけに渡す。
    const hideVideo = video?.provider === "youtube" && !knownUrl && !allowYoutube;
    return {
      title,
      artist: getArtistName(track),
      ...(!hideVideo && artwork),
      ...(!hideVideo && video && { video }),
      ...describeCover({ work: track.work, titles: [receivedTitle, title] }),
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
  const work = selectWorks().as("work");
  const artwork = selectLiveArtwork({ now });
  const shared = selectSharedArtwork({ now });
  return db
    .select()
    .from(recent)
    .fullJoin(current, sql`true`)
    .leftJoin(musicTrackLocalization, eq(musicTrackLocalization.trackKey, recent.trackKey))
    .leftJoin(work, eq(work.sameTrackKey, selectSameTrackKey({ trackKey: recent.trackKey })))
    .leftJoin(artwork, eq(artwork.trackKey, recent.trackKey))
    .leftJoin(shared, eq(shared.group, selectSameTrackKey({ trackKey: recent.trackKey })))
    .orderBy(desc(recent.listenedAt), desc(recent.trackKey));
}

async function findTrackDetails({ trackKey, now }: { trackKey: string; now: Date }) {
  const track = db
    .select({ trackKey: sql<string>`${trackKey}::text`.as("playing_track_key") })
    .from(sql`(values (1)) as one`)
    .as("track");
  const work = selectWorks().as("work");
  const artwork = selectLiveArtwork({ now });
  const shared = selectSharedArtwork({ now });
  const [details] = await db
    .select()
    .from(track)
    .leftJoin(musicTrackLocalization, eq(musicTrackLocalization.trackKey, track.trackKey))
    .leftJoin(work, eq(work.sameTrackKey, selectSameTrackKey({ trackKey: track.trackKey })))
    .leftJoin(artwork, eq(artwork.trackKey, track.trackKey))
    .leftJoin(shared, eq(shared.group, selectSameTrackKey({ trackKey: track.trackKey })));
  return {
    localization: details.music_track_localization,
    work: details.work,
    artwork: details.live_artwork?.url ? details.live_artwork : details.shared_artwork,
  };
}

export async function queryListeningNow({
  now,
  recentLimit,
  allowYoutube = false,
}: {
  now: Date;
  recentLimit: number;
  allowYoutube?: boolean;
}): Promise<ListeningNow> {
  const rows = await selectCurrentAndRecent({ now, recentLimit });
  const current = rows[0]?.current;
  const recent = rows.flatMap((row) => {
    if (!row.recent) return [];
    const artwork = row.live_artwork?.url ? row.live_artwork : row.shared_artwork;
    return [{ ...row.recent, localization: row.music_track_localization, work: row.work, artwork }];
  });
  const toPublicTrack = createPublicTrackBuilder(allowYoutube);

  const describeCurrent = async (playing: NonNullable<typeof current>) => {
    // 再生中の曲のハッシュは DB に無いので、最近の記録に同じ曲が無いときだけ引き直す
    const { trackKey } = buildListenKeys(playing);
    const { localization, work, artwork } =
      recent.find((listen) => listen.trackKey === trackKey) ??
      (await findTrackDetails({ trackKey, now }));
    return {
      ...toPublicTrack({ ...playing, localization, work, artwork }),
      ...(playing.artworkId && {
        artworkUrl: buildPhoneArtworkUrl({ artworkId: playing.artworkId }),
        itunesUrl: undefined,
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

/** 期間内の記録を 1 回だけ読んで元のキーごとにまとめ、日英の表記をそろえてから 3 つの順位を数える */
function selectRankings({ period, now }: { period: ListeningPeriod; now: Date }) {
  const days = listeningPeriods.find(({ id }) => id === period)?.days;
  const received = db.$with("received").as(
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

  const work = db.$with("work").as(selectWorks());
  // 別の曲として登録された原曲と別表記が日本語名で同じ曲になると、対応が 2 段になる。カバーだけ取り残さない
  const originalWork = db
    .select({
      sameTrackKey: sql<string>`${work.sameTrackKey}`.as("original_same_track_key"),
      workKey: sql<string>`${work.workKey}`.as("original_work_key"),
    })
    .from(work)
    .as("original_work");
  const sameTrackKey = selectSameTrackKey({ trackKey: received.trackKey });
  // 同じ曲の日英の表記は、元のキーごとに別の行のまま sameTrackKey だけが一致する
  const recording = db.$with("recording").as(
    db
      .select({
        trackKey: received.trackKey,
        sameTrackKey: sameTrackKey.as("same_track_key"),
        sameArtistKey:
          sql<string>`coalesce(${musicTrackLocalization.localizedArtistKey}, ${received.artistKey})`.as(
            "same_artist_key",
          ),
        workKey:
          sql<string>`coalesce(${originalWork.workKey}, ${work.workKey}, ${sameTrackKey})`.as(
            "work_key",
          ),
        listenCount: received.listenCount,
        lastListenedAt: received.lastListenedAt,
        lastReleaseAt: received.lastReleaseAt,
      })
      .from(received)
      .leftJoin(musicTrackLocalization, eq(musicTrackLocalization.trackKey, received.trackKey))
      .leftJoin(work, eq(work.sameTrackKey, sameTrackKey))
      .leftJoin(originalWork, eq(originalWork.sameTrackKey, work.workKey)),
  );

  const listenCount = sum(recording.listenCount).mapWith(Number);
  // 曲名・アーティスト・画像が別々の録音から混ざらないよう、代表の録音だけを選ぶ
  const latestTrackKey = sql<string>`(array_agg(${recording.trackKey} order by ${recording.lastListenedAt} desc, ${recording.trackKey} desc))[1]`;
  const rankBy = (...order: SQLWrapper[]) =>
    sql`row_number() over (order by ${sql.join(order, sql`, `)})`.mapWith(Number).as("rank");

  const topTracks = db
    .select({
      list: sql<RankingList>`'tracks'`.as("list"),
      rank: rankBy(desc(listenCount), desc(max(recording.lastListenedAt)), recording.sameTrackKey),
      trackKey: latestTrackKey.as("entry_track_key"),
      count: listenCount.as("count"),
      recordingCount: sql`1`.mapWith(Number).as("recording_count"),
    })
    .from(recording)
    .groupBy(recording.sameTrackKey)
    .orderBy(({ rank }) => rank)
    .limit(TOP_LIMIT);

  const topWorks = db
    .select({
      list: sql<RankingList>`'works'`.as("list"),
      rank: rankBy(desc(listenCount), desc(max(recording.lastListenedAt)), recording.workKey),
      trackKey: latestTrackKey.as("entry_track_key"),
      count: listenCount.as("count"),
      recordingCount: countDistinct(recording.sameTrackKey).as("recording_count"),
    })
    .from(recording)
    .groupBy(recording.workKey)
    .orderBy(({ rank }) => rank)
    .limit(TOP_LIMIT);

  const topArtists = db
    .select({
      list: sql<RankingList>`'artists'`.as("list"),
      rank: rankBy(desc(listenCount), desc(max(recording.lastListenedAt)), recording.sameArtistKey),
      trackKey: latestTrackKey.as("entry_track_key"),
      count: listenCount.as("count"),
      recordingCount: count().as("recording_count"),
    })
    .from(recording)
    .groupBy(recording.sameArtistKey)
    .orderBy(({ rank }) => rank)
    .limit(TOP_LIMIT);

  const entry = unionAll(topTracks, topWorks, topArtists).as("entry");
  // 全記録を曲名ごと並べ替えずに済むよう、曲の情報は順位に残った録音だけ主キーで引く
  const latestListen = alias(musicListen, "latest_listen");
  const latestRelease = alias(musicListen, "latest_release");
  const artwork = selectLiveArtwork({ now });
  const shared = selectSharedArtwork({ now });
  return db
    .with(received, work, recording)
    .select({
      list: entry.list,
      count: entry.count,
      recordingCount: entry.recordingCount,
      title: latestListen.title,
      artist: latestListen.artist,
      releaseMbid: latestRelease.releaseMbid,
      localization: { title: musicTrackLocalization.title, artist: musicTrackLocalization.artist },
      work: {
        isCover: work.isCover,
        originalTitle: work.originalTitle,
        originalArtist: work.originalArtist,
      },
      artwork: {
        url: sql<string | null>`coalesce(${artwork.url}, ${shared.url})`,
        itunesUrl: sql<
          string | null
        >`case when ${artwork.url} is null then ${shared.itunesUrl} else ${artwork.itunesUrl} end`,
      },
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
    .leftJoin(musicTrackLocalization, eq(musicTrackLocalization.trackKey, entry.trackKey))
    .leftJoin(work, eq(work.sameTrackKey, recording.sameTrackKey))
    .leftJoin(artwork, eq(artwork.trackKey, entry.trackKey))
    .leftJoin(shared, eq(shared.group, recording.sameTrackKey))
    .orderBy(entry.rank);
}

export async function queryListeningRanking({
  period,
  now,
  allowYoutube = false,
}: {
  period: ListeningPeriod;
  allowYoutube?: boolean;
  now: Date;
}): Promise<ListeningRanking> {
  const rows = await selectRankings({ period, now });
  const toPublicTrack = createPublicTrackBuilder(allowYoutube);
  const pick = (list: RankingList) => rows.filter((row) => row.list === list);

  return {
    topTracks: pick("tracks").map((row) => ({ ...toPublicTrack(row), count: row.count })),
    topWorks: pick("works").map((row) => ({
      ...toPublicTrack(row),
      count: row.count,
      recordingCount: row.recordingCount,
    })),
    topArtists: pick("artists").map((row) => ({
      artist: getArtistName(row),
      count: row.count,
    })),
  };
}
