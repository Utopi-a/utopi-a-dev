import type { ReactNode } from "react";
import { EmbedCard } from "@/features/blog/embeds/media/embed-card";
import { findMediaEmbed } from "@/features/blog/embeds/media/find-media-embed";

export function renderMediaEmbed({
  href,
  preview,
  rel,
}: {
  href: string;
  preview: boolean;
  rel?: string;
}): ReactNode | null {
  const embed = findMediaEmbed({ href });
  return embed ? <EmbedCard embed={embed} href={href} preview={preview} rel={rel} /> : null;
}
