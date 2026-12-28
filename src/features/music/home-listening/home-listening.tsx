"use client";

import Link from "next/link";
import { useListeningNow } from "@/features/music/listening-summary/use-listening-summary";
import { TrackArtwork } from "@/features/music/track-artwork/track-artwork";
import "@/features/music/music.css";

export function HomeListening() {
  const { nowPlaying, recent } = useListeningNow();
  const track = nowPlaying ?? recent?.[0];

  return (
    <div className="music-home">
      {track ? (
        <Link href="/music" prefetch={false} className="music-home-link">
          <span className="music-home-label">
            {nowPlaying?.playback ? "再生中" : nowPlaying ? "直近の再生" : "最近聴いた曲"}
          </span>
          <TrackArtwork track={track} />
          <span className="music-home-track">
            {track.title} / {track.artist}
          </span>
          {track.cover !== undefined ? <span className="music-cover">カバー</span> : null}
        </Link>
      ) : null}
    </div>
  );
}
