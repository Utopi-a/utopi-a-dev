"use client";

import { AudioLinesIcon, Disc3Icon } from "lucide-react";
import { type ReactNode, useState } from "react";
import {
  type ListeningNow,
  type ListeningPeriod,
  listeningPeriods,
  type Track,
} from "@/features/music/listening-summary/listening-summary";
import {
  type LivePlayback,
  useMusicListening,
  usePlaybackPosition,
} from "@/features/music/listening-summary/use-listening-summary";
import { TrackLink, useCreditedArtwork } from "@/features/music/track-link/track-link";
import { YoutubePreferences } from "@/features/music/youtube-preferences";
import "@/features/music/music.css";

const songRankings = [
  { id: "topTracks", label: "音源別" },
  { id: "topWorks", label: "楽曲別" },
] as const;

type SongRanking = (typeof songRankings)[number]["id"];

type SongRow = Track & { count: number; recordingCount?: number };

export function MusicView({ youtubeAvailable = false }: { youtubeAvailable?: boolean }) {
  const [period, setPeriod] = useState<ListeningPeriod>("7d");
  const [songRanking, setSongRanking] = useState<SongRanking>("topTracks");
  const { nowPlaying, recent, ranking, isPrivate, hasNowError, hasRankingError } =
    useMusicListening({ period });

  if (isPrivate) return null;

  const songs: SongRow[] = ranking?.[songRanking] ?? [];

  return (
    <>
      <header className="music-head">
        <h1 className="site-title">音楽</h1>
        <YoutubePreferences available={youtubeAvailable} />
      </header>

      {nowPlaying ? (
        <section className="music-now music-feature">
          <TrackName
            track={nowPlaying}
            isCurrent
            heading={
              <h2 className="music-status">
                {nowPlaying.playback ? (
                  <AudioLinesIcon aria-hidden="true" />
                ) : (
                  <Disc3Icon aria-hidden="true" />
                )}
                {nowPlaying.playback ? "再生中" : "直近の再生"}
              </h2>
            }
          >
            {nowPlaying.playback ? (
              <PlaybackPosition
                playback={{ ...nowPlaying.playback, receivedAt: nowPlaying.receivedAt }}
              />
            ) : null}
          </TrackName>
        </section>
      ) : null}

      <section>
        <div className="music-toolbar">
          <h2 className="site-heading">よく聴く音楽</h2>
          <fieldset className="music-choices music-period">
            <legend className="sr-only">集計する期間</legend>
            {listeningPeriods.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                className="music-choice"
                aria-pressed={id === period}
                onClick={() => setPeriod(id)}
              >
                {label}
              </button>
            ))}
          </fieldset>
        </div>
        {!ranking ? (
          <PendingNote hasError={hasRankingError} subject="ランキング" />
        ) : ranking.topTracks.length === 0 ? (
          <p className="music-note">この期間の記録はありません</p>
        ) : (
          <div className="music-rankings">
            <div>
              <fieldset className="music-choices music-ranking-head">
                <legend className="sr-only">曲の集計単位</legend>
                {songRankings.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    className="music-choice"
                    aria-pressed={id === songRanking}
                    onClick={() => setSongRanking(id)}
                  >
                    {label}
                  </button>
                ))}
              </fieldset>
              <ol className="music-songs">
                {songs.map(({ count, recordingCount = 1, ...track }, index) => (
                  <li
                    key={`${track.artist}\n${track.title}`}
                    className={!nowPlaying && index === 0 ? "music-row music-feature" : "music-row"}
                  >
                    <TrackName track={track} />
                    <div className="music-meta music-counts">
                      <span>{count}回</span>
                      {recordingCount > 1 ? <span>{recordingCount}音源</span> : null}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <h3 className="music-subheading music-ranking-head">アーティスト</h3>
              <ol className="music-artists">
                {ranking.topArtists.map(({ artist, count }) => (
                  <li key={artist} className="music-row">
                    <span className="music-title">{artist}</span>
                    <span className="music-bar" aria-hidden="true">
                      <span style={{ width: `${(count / ranking.topArtists[0].count) * 100}%` }} />
                    </span>
                    <span className="music-meta">{count}回</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </section>

      <section>
        <h2 className="site-heading music-toolbar">最近聴いた曲</h2>
        {!recent ? (
          <PendingNote hasError={hasNowError} subject="再生履歴" />
        ) : recent.length === 0 ? (
          <p className="music-note">まだ記録はありません</p>
        ) : (
          groupByDay(recent).map(([date, listens]) => (
            <div key={date}>
              <h3 className="music-day">{date.replaceAll("-", " / ")}</h3>
              <ul className="music-recent">
                {listens.map((listen, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 同じ日に同じ曲を繰り返し聴くことがある。公開データに時刻は含めない。
                  <li key={index}>
                    <TrackName track={listen} />
                    <time dateTime={date} className="sr-only">
                      {date.replaceAll("-", "/")}
                    </time>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </>
  );
}

function groupByDay(recent: ListeningNow["recent"]) {
  const days = new Map<string, ListeningNow["recent"]>();
  for (const listen of recent) {
    const day = days.get(listen.listenedOn);
    if (day) day.push(listen);
    else days.set(listen.listenedOn, [listen]);
  }
  return [...days];
}

function PendingNote({ hasError, subject }: { hasError: boolean; subject: string }) {
  return (
    <p className="music-note">
      {hasError
        ? `${subject}を取得できませんでした。しばらくしてから再読み込みしてください。`
        : "読み込み中"}
    </p>
  );
}

function PlaybackPosition({ playback }: { playback: LivePlayback }) {
  const position = usePlaybackPosition(playback);
  if (position === null) return null;

  const elapsed = formatPlaybackTime(position);
  if (!playback.durationMs) {
    return (
      <p className="music-playback music-meta">
        <span className="sr-only">再生位置 </span>
        {elapsed}
      </p>
    );
  }

  const total = formatPlaybackTime(playback.durationMs);
  return (
    <div className="music-playback music-meta">
      <span aria-hidden="true">{elapsed}</span>
      <progress
        className="music-progress"
        aria-label="再生位置"
        aria-valuetext={`${elapsed} / ${total}`}
        max={playback.durationMs}
        value={position}
      />
      <span aria-hidden="true">{total}</span>
    </div>
  );
}

function formatPlaybackTime(ms: number) {
  const totalSeconds = Math.floor(ms / 1_000);
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

function TrackName({
  track,
  isCurrent,
  heading,
  children,
}: {
  track: Track;
  isCurrent?: boolean;
  heading?: ReactNode;
  children?: ReactNode;
}) {
  const { artwork, credit } = useCreditedArtwork({ track, isCurrent, inList: !isCurrent });

  return (
    <div className="music-track">
      <span className="music-sleeve">{artwork}</span>
      <div className="music-track-text">
        {heading}
        <span className="music-track-title">
          <TrackLink track={track}>
            <span className="music-title">{track.title}</span>
          </TrackLink>
          {track.cover !== undefined ? (
            <>
              {" "}
              <span className="music-cover">カバー</span>
            </>
          ) : null}
        </span>
        <span className="music-artist">{track.artist}</span>
        {track.cover ? (
          <span className="music-artist">
            原曲{" "}
            {isSameTitle(track.title, track.cover.originalTitle)
              ? track.cover.originalArtist
              : `${track.cover.originalTitle} / ${track.cover.originalArtist}`}
          </span>
        ) : null}
      </div>
      {credit}
      {children}
    </div>
  );
}

function isSameTitle(a: string, b: string) {
  const [left, right] = [a, b].map((title) => title.normalize("NFKC").trim().toLowerCase());
  return left === right;
}
