import { type ReactNode, useState } from "react";
import type { Track } from "@/features/music/listening-summary/listening-summary";
import { TrackArtwork } from "@/features/music/track-artwork/track-artwork";

const YOUTUBE_THUMBNAIL_PREFIX = "https://i.ytimg.com/";
const PHONE_ARTWORK_PREFIX = "/api/music/artwork/";

export function TrackLink({ track, children }: { track: Track; children: ReactNode }) {
  const { href, action } = resolveDestination(track);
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
    </a>
  );
}

/**
 * 提供元の表示は画像を使う条件なので、画像と組で返す。
 * ホームでは画像が音楽ページへのリンクの中にあり、提供元へのリンクは外に置く必要がある。
 */
export function useCreditedArtwork({
  track,
  isCurrent,
  inList = false,
}: {
  track: Track;
  isCurrent?: boolean;
  inList?: boolean;
}) {
  const { itunesUrl, artworkUrl, video } = track;
  const [failedBadgeUrl, setFailedBadgeUrl] = useState<string>();

  // 再生中は、iTunes で見つけた曲にも端末のジャケットが届くことがある
  if (itunesUrl && artworkUrl && !artworkUrl.startsWith(PHONE_ARTWORK_PREFIX)) {
    if (failedBadgeUrl === itunesUrl) {
      return {
        artwork: <TrackArtwork track={{ ...track, artworkUrl: null }} isCurrent={isCurrent} />,
        credit: null,
      };
    }
    const badge = inList
      ? {
          className: "music-itunes-badge music-itunes-small",
          width: 79,
          height: 16,
          src: "/music/itunes-small.svg",
          action: "を iTunes Store で開く",
        }
      : {
          className: "music-itunes-badge",
          width: 110,
          height: 40,
          src: "/music/itunes-badge.png",
          action: "Download on iTunes",
        };
    return {
      artwork: <TrackArtwork track={track} isCurrent={isCurrent} />,
      credit: (
        <CreditLink href={itunesUrl} name={`${track.title} / ${track.artist} ${badge.action}`}>
          {/* biome-ignore lint/performance/noImgElement: バッジ を加工せずに表示する */}
          <img
            key={itunesUrl}
            className={badge.className}
            alt=""
            width={badge.width}
            height={badge.height}
            src={badge.src}
            onError={() => setFailedBadgeUrl(itunesUrl)}
          />
        </CreditLink>
      ),
    };
  }

  const isYoutubeThumbnail =
    video?.provider === "youtube" && artworkUrl?.startsWith(YOUTUBE_THUMBNAIL_PREFIX);
  return {
    artwork: <TrackArtwork track={track} isCurrent={isCurrent} />,
    credit: isYoutubeThumbnail ? (
      <CreditLink
        href={buildYoutubeUrl(video.id)}
        name={`${track.title} / ${track.artist} の元動画を YouTube で開く`}
      >
        {/* biome-ignore lint/performance/noImgElement: 公式の SVG を加工せずに表示する */}
        <img className="music-youtube-icon" alt="" src="/music/youtube-icon.svg" />
        YouTube
      </CreditLink>
    ) : null,
  };
}

function CreditLink({ href, name, children }: { href: string; name: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="music-credit"
      aria-label={`${name}（新しいタブで開く）`}
    >
      {children}
    </a>
  );
}

function buildYoutubeUrl(videoId: string) {
  return `https://www.youtube.com/watch?${new URLSearchParams({ v: videoId })}`;
}

function resolveDestination({ title, artist, itunesUrl, video }: Track) {
  if (itunesUrl) return { href: itunesUrl, action: "iTunes で購入" };

  switch (video?.provider) {
    case "youtube":
      return {
        href: buildYoutubeUrl(video.id),
        action: "YouTube で聴く",
      };
    case "niconico":
      return {
        href: `https://www.nicovideo.jp/watch/${encodeURIComponent(video.id)}`,
        action: "ニコニコ動画で聴く",
      };
    default:
      return {
        href: `https://music.youtube.com/search?${new URLSearchParams({ q: `${title} ${artist}` })}`,
        action: "YouTube Music で検索",
      };
  }
}
