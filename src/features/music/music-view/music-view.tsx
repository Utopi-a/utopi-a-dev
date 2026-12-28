"use client";

import { useState } from "react";
import {
  type ListeningPeriod,
  listeningPeriods,
  type Track,
} from "@/features/music/listening-summary/listening-summary";
import {
  useListeningNow,
  useListeningRanking,
} from "@/features/music/listening-summary/use-listening-summary";
import { TrackArtwork } from "@/features/music/track-artwork/track-artwork";
import "@/features/music/music.css";

export function MusicView() {
  const [period, setPeriod] = useState<ListeningPeriod>("7d");
  const { nowPlaying, recent, isPrivate, hasError: hasNowError } = useListeningNow();
  const { ranking, hasError: hasRankingError } = useListeningRanking({ period });

  if (isPrivate || ranking === null) return null;

  return (
    <>
      <header className="pf-page-head">
        <h1 className="site-title">音楽</h1>
      </header>

      {nowPlaying ? (
        <section className="pf-section">
          <h2 className="site-heading">再生中</h2>
          <div className="pf-section-body music-now">
            <TrackName track={nowPlaying} />
          </div>
        </section>
      ) : null}

      <section className="pf-section">
        <h2 className="site-heading">よく聴く音楽</h2>
        <div className="pf-section-body">
          <fieldset className="music-periods">
            <legend className="sr-only">集計する期間</legend>
            {listeningPeriods.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                className="music-period"
                aria-pressed={id === period}
                onClick={() => setPeriod(id)}
              >
                {label}
              </button>
            ))}
          </fieldset>
          {!ranking ? (
            <PendingNote hasError={hasRankingError} />
          ) : ranking.topTracks.length === 0 ? (
            <p className="music-note">この期間の記録はありません</p>
          ) : (
            <div className="music-rankings">
              <div>
                <h3 className="music-subheading">曲</h3>
                <ol className="pf-list">
                  {ranking.topTracks.map((track) => (
                    <li key={`${track.artist}\n${track.title}`} className="music-row">
                      <TrackName track={track} />
                      <span className="music-meta">{track.count}回</span>
                    </li>
                  ))}
                </ol>
              </div>
              <div>
                <h3 className="music-subheading">アーティスト</h3>
                <ol className="pf-list">
                  {ranking.topArtists.map(({ artist, count }) => (
                    <li key={artist} className="music-row">
                      <span className="music-title">{artist}</span>
                      <span className="music-meta">{count}回</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="pf-section">
        <h2 className="site-heading">最近聴いた曲</h2>
        <div className="pf-section-body">
          {!recent ? (
            <PendingNote hasError={hasNowError} />
          ) : recent.length === 0 ? (
            <p className="music-note">まだ記録はありません</p>
          ) : (
            <ul className="pf-list music-recent">
              {recent.map((listen, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 日付までしか届かず、同じ日の同じ曲を区別できない。行の状態は TrackArtwork が曲ごとに作り直す
                <li key={index} className="music-row">
                  <TrackName track={listen} />
                  <time dateTime={listen.listenedOn} className="music-meta">
                    {listen.listenedOn.replaceAll("-", "/")}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}

function PendingNote({ hasError }: { hasError: boolean }) {
  return <p className="music-note">{hasError ? "いまは表示できません" : "読み込み中"}</p>;
}

function TrackName({ track }: { track: Track }) {
  return (
    <div className="music-track">
      <TrackArtwork track={track} />
      <div className="music-track-text">
        <span className="music-title">{track.title}</span>
        <span className="music-artist">{track.artist}</span>
      </div>
    </div>
  );
}
