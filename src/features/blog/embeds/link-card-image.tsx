"use client";

import { useState } from "react";

/** 直接の読み込みを拒むサイトがあるので、失敗したら枠ごと消して題名に幅を譲る。 */
export function LinkCardImage({ src }: { src: string }) {
  const [hasFailed, setHasFailed] = useState(false);
  if (hasFailed) return null;
  return (
    <span className="blog-link-card-image">
      {/* biome-ignore lint/performance/noImgElement: 任意の外部画像を next/image の中継対象にしない */}
      <img
        // 操作できるようになる前に失敗した画像では error が届かない
        ref={(image) => {
          if (image?.complete && image.naturalWidth === 0) setHasFailed(true);
        }}
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setHasFailed(true)}
      />
    </span>
  );
}
