import "./embed-card.css";

import { ExternalLinkIcon } from "lucide-react";
import { EmbedFrame, type EmbedFrameSource } from "@/features/blog/embeds/media/embed-frame";

export type Embed = EmbedFrameSource & {
  /** 「YouTube で開く」のように、元のページへのリンクに出す名前 */
  provider: string;
};

/** iframe が遮断されても読めるように、元のページへのリンクを必ず添える。 */
export function EmbedCard({
  embed: { provider, ...source },
  href,
  preview,
  rel = "noopener",
}: {
  embed: Embed;
  href: string;
  preview: boolean;
  rel?: string;
}) {
  return (
    <div
      className="blog-embed-card"
      data-size={typeof source.size === "number" ? undefined : source.size}
    >
      <EmbedFrame key={source.src} {...source} preview={preview} />
      <a href={href} target="_blank" rel={rel} className="blog-embed-link">
        {provider} で開く
        <ExternalLinkIcon aria-hidden="true" className="size-3.5" />
      </a>
    </div>
  );
}
