import Image from "next/image";
import { type CSSProperties, useEffect, useState } from "react";
import type { Track } from "@/features/music/listening-summary/listening-summary";

const ITUNES_THUMBNAIL =
  /^https:\/\/is\d+-ssl\.mzstatic\.com\/image\/thumb\/[^\s?#]+\/100x100bb\.jpg$/;
const NICO_THUMBNAIL_PREFIX = "https://nicovideo.cdn.nimg.jp/thumbnails/";
const PHONE_ARTWORK_PREFIX = "/api/music/artwork/";
const PHONE_ARTWORK_RETRY_DELAYS_MS = [2_000, 10_000];

/** 曲名とアーティスト名は必ず隣に文字で出すので、ジャケットは装飾として扱う。 */
export function TrackArtwork({ track, isCurrent = false }: { track: Track; isCurrent?: boolean }) {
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
        <CoverImage
          key={`${artist}\n${title}\n${artworkUrl}`}
          src={artworkUrl}
          isCurrent={isCurrent}
        />
      ) : null}
    </span>
  );
}

function CoverImage({ src, isCurrent }: { src: string; isCurrent: boolean }) {
  const [useOriginal, setUseOriginal] = useState(false);
  const large =
    !useOriginal && ITUNES_THUMBNAIL.test(src)
      ? src.replace(/100x100bb\.jpg$/, "300x300bb.jpg")
      : null;
  const [hasFailed, setHasFailed] = useState(false);
  const [failureCount, setFailureCount] = useState(0);
  // 再生中の曲は次の曲まで URL が変わらないので、一時的な失敗ならここで読み直す
  const retryDelay =
    isCurrent && hasFailed && src.startsWith(PHONE_ARTWORK_PREFIX)
      ? PHONE_ARTWORK_RETRY_DELAYS_MS[failureCount - 1]
      : undefined;

  useEffect(() => {
    if (retryDelay === undefined) return;
    const timer = setTimeout(() => setHasFailed(false), retryDelay);
    return () => clearTimeout(timer);
  }, [retryDelay]);

  function handleError() {
    setHasFailed(true);
    setFailureCount((count) => count + 1);
  }

  const loading = isCurrent ? "eager" : "lazy";
  // 表示の大きさは CSS で決まる。横長の画像を正方形に切り抜いてもぼやけない幅を指定する
  const optimizedSize = isCurrent ? 256 : 128;
  if (hasFailed) return null;

  // この配信元は CORS を許可せず、下の img では読み込めないので、同一オリジンの画像最適化を通す
  if (src.startsWith(NICO_THUMBNAIL_PREFIX)) {
    return (
      <Image
        className="music-artwork-cover"
        alt=""
        loading={loading}
        width={optimizedSize}
        height={optimizedSize}
        src={src}
        onError={handleError}
      />
    );
  }

  return (
    // biome-ignore lint/performance/noImgElement: 配信元の小さな画像をそのまま使い、画像最適化の対象は CORS 非対応の配信元に限る
    <img
      className="music-artwork-cover"
      alt=""
      loading={loading}
      decoding="async"
      // 配信元へ Cookie と閲覧中のページを送らない。属性は順に設定されるので src より前に書く
      crossOrigin="anonymous"
      referrerPolicy="no-referrer"
      sizes={large ? (isCurrent ? "8rem" : "auto, 10rem") : undefined}
      srcSet={large ? `${src} 100w, ${large} 300w` : undefined}
      src={src}
      onError={(event) => {
        // 拡大版は常に配信されるとは限らない。検索APIが返した元の画像を一度だけ試す。
        if (large && event.currentTarget.currentSrc === large) {
          setUseOriginal(true);
          return;
        }
        handleError();
      }}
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
