import { type CSSProperties, useState } from "react";

export type ArtworkTrack = {
  title: string;
  artist: string;
  artworkUrl?: string | null;
};

/** 曲名とアーティスト名は必ず隣に文字で出すので、ジャケットは装飾として扱う。 */
export function TrackArtwork({ track }: { track: ArtworkTrack }) {
  const { title, artist, artworkUrl } = track;

  return (
    <span
      className="music-artwork"
      aria-hidden="true"
      style={{ "--music-artwork-hue": computeTrackHue({ title, artist }) } as CSSProperties}
    >
      {/* 画像の下に常に敷き、読み込み中も失敗後も空白にしない */}
      <svg className="music-artwork-record" viewBox="0 0 48 48" aria-hidden="true">
        <circle className="music-artwork-disc" cx="24" cy="24" r="20" />
        <circle className="music-artwork-groove" cx="24" cy="24" r="16.5" />
        <circle className="music-artwork-groove" cx="24" cy="24" r="12.5" />
        <circle className="music-artwork-label" cx="24" cy="24" r="8" />
        <circle className="music-artwork-disc" cx="24" cy="24" r="1.5" />
      </svg>
      {artworkUrl ? (
        // 前の曲の画像や失敗の記録を、次の曲へ持ち越さない
        <CoverImage key={`${artist}\n${title}\n${artworkUrl}`} src={artworkUrl} />
      ) : null}
    </span>
  );
}

function CoverImage({ src }: { src: string }) {
  const [hasFailed, setHasFailed] = useState(false);
  if (hasFailed) return null;

  return (
    // biome-ignore lint/performance/noImgElement: 配信元の小さな画像をそのまま使い、画像最適化の対象ドメインを増やさない
    <img
      className="music-artwork-cover"
      alt=""
      loading="lazy"
      decoding="async"
      // 配信元へ Cookie と閲覧中のページを送らない。属性は順に設定されるので src より前に書く
      crossOrigin="anonymous"
      referrerPolicy="no-referrer"
      src={src}
      onError={() => setHasFailed(true)}
    />
  );
}

function computeTrackHue({ title, artist }: { title: string; artist: string }) {
  let hash = 0;
  for (const character of `${artist}\n${title}`) {
    hash = (Math.imul(hash, 31) + (character.codePointAt(0) ?? 0)) >>> 0;
  }
  return hash % 360;
}
