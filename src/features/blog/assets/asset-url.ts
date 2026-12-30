import type { BlogImage } from "@/features/blog/model";

export type UploadedAsset = BlogImage & { url: string; fileName: string };

export function buildAssetUrl({ id, width }: { id: string; width?: number }) {
  return width ? `/blog/media/${id}/${width}` : `/blog/media/${id}`;
}
