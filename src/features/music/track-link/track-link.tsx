import { ArrowUpRightIcon, SearchIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Track } from "@/features/music/listening-summary/listening-summary";

export function TrackLink({ track, children }: { track: Track; children: ReactNode }) {
  const { href, action, Icon } = resolveDestination(track);
  const name = `${track.title} / ${track.artist} を ${action}（新しいタブで開く）`;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="music-track-link"
      aria-label={name}
      title={name}
    >
      {children}
      <span className="music-track-link-suffix" aria-hidden="true">
        <Icon className="music-track-link-icon" />
      </span>
    </a>
  );
}

function resolveDestination({ title, artist, video }: Track) {
  switch (video?.provider) {
    case "youtube":
      return {
        href: `https://www.youtube.com/watch?${new URLSearchParams({ v: video.id })}`,
        action: "YouTube で聴く",
        Icon: ArrowUpRightIcon,
      };
    case "niconico":
      return {
        href: `https://www.nicovideo.jp/watch/${encodeURIComponent(video.id)}`,
        action: "ニコニコ動画で聴く",
        Icon: ArrowUpRightIcon,
      };
    default:
      return {
        href: `https://music.youtube.com/search?${new URLSearchParams({ q: `${title} ${artist}` })}`,
        action: "YouTube Music で検索",
        Icon: SearchIcon,
      };
  }
}
