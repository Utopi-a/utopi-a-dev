"use client";

import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import type { Track } from "@/features/music/listening-summary/listening-summary";
import { useHomeListening } from "@/features/music/listening-summary/use-listening-summary";
import { TrackLink, useCreditedArtwork } from "@/features/music/track-link/track-link";
import "@/features/music/music.css";

export function HomeListening() {
  const { nowPlaying, recent, hasError, isPrivate } = useHomeListening();
  const track = nowPlaying ?? recent?.[0];

  // 初回の応答を待つ間だけ、曲の表示位置を確保する。
  if (!track && (hasError || isPrivate || recent !== undefined)) return null;

  const label = nowPlaying?.playback ? "再生中" : nowPlaying ? "直近の再生" : "最近聴いた曲";

  return (
    <div className="music-home">
      {track ? <HomeTrack track={track} label={label} isCurrent={nowPlaying !== null} /> : null}
    </div>
  );
}

function HomeTrack({
  track,
  label,
  isCurrent,
}: {
  track: Track;
  label: string;
  isCurrent: boolean;
}) {
  const { artwork, credit } = useCreditedArtwork({ track, isCurrent });

  return (
    <>
      <Link
        href="/music"
        prefetch={false}
        className="music-home-link"
        aria-label={`${label}（音楽ページへ）`}
        title="音楽ページへ"
      >
        {artwork}
        <span className="music-home-label">
          {label}
          <ChevronRightIcon aria-hidden="true" />
        </span>
      </Link>
      <div className="music-home-song">
        <TrackLink track={track}>
          <span className="music-home-track">
            {track.title} / {track.artist}
          </span>
        </TrackLink>
        {track.cover !== undefined ? <span className="music-cover">カバー</span> : null}
      </div>
      {credit}
    </>
  );
}
