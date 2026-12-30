import { buildAssetUrl } from "@/features/blog/assets/asset-url";
import type { QuickPhoto } from "./quick-draft";

function escapeAlt({ alt }: { alt: string }) {
  return alt
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\[\]`*_<>&~$!]/g, "\\$&");
}

export function composeShortBody({ text, photos }: { text: string; photos: QuickPhoto[] }) {
  if (photos.length === 0) return text;
  const images = photos.map(
    ({ assetId, alt }) => `![${escapeAlt({ alt })}](${buildAssetUrl({ id: assetId })})`,
  );
  return [text.trimEnd(), ...images].filter(Boolean).join("\n\n");
}
