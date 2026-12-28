"use client";

import Link from "next/link";
import { useHomeListening } from "@/features/music/listening-summary/use-listening-summary";
import { TrackArtwork } from "@/features/music/track-artwork/track-artwork";
import { TrackLink } from "@/features/music/track-link/track-link";
import "@/features/music/music.css";

export function HomeListening() {
  const { nowPlaying, recent } = useHomeListening();
  const track = nowPlaying ?? recent?.[0];

  const label = nowPlaying?.playback ? "再生中" : nowPlaying ? "直近の再生" : "最近聴いた曲";

  return (
    <div className="music-home">
      {track ? (
        <>
          <Link
            href="/music"
            prefetch={false}
            className="music-home-link"
            aria-label={`${label}（音楽ページへ）`}
            title="音楽ページへ"
          >
            <span className="music-home-label">{label}</span>
            <TrackArtwork track={track} isCurrent={nowPlaying !== null} />
          </Link>
          <TrackLink track={track}>
            <span className="music-home-track">
              {track.title} / {track.artist}
            </span>
          </TrackLink>
          {track.cover !== undefined ? <span className="music-cover">カバー</span> : null}
        </>
      ) : null}
    </div>
  );
}
