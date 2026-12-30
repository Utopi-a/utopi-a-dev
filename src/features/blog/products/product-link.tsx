"use client";

import { ArrowUpRightIcon } from "lucide-react";
import type { MouseEvent } from "react";
import type { BlogProductLink } from "@/db/schema/blog";

const middleButton = 1;

export function ProductLink({
  link: { provider, url, affiliate },
  postId,
  product,
}: {
  link: BlogProductLink;
  postId: string | null;
  product: { id: string; name: string };
}) {
  function countClick() {
    if (postId === null) return;
    try {
      navigator.sendBeacon(
        "/api/blog/click",
        JSON.stringify({ postId, productId: product.id, provider }),
      );
    } catch {
      // sendBeacon を取り除く拡張機能がある。数えられなくても遷移はさせる
    }
  }

  return (
    <a
      href={url}
      target="_blank"
      rel={affiliate ? "sponsored nofollow noopener" : "noopener"}
      aria-label={`${provider}で「${product.name}」を見る（新しいタブで開く）`}
      onClick={countClick}
      onAuxClick={(event: MouseEvent) => {
        if (event.button === middleButton) countClick();
      }}
      className="blog-product-link"
    >
      {provider}
      <ArrowUpRightIcon aria-hidden="true" className="size-3.5 shrink-0" />
    </a>
  );
}
