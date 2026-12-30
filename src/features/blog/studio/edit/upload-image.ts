import { z } from "zod";
import type { UploadedAsset } from "@/features/blog/assets/asset-url";

const maxDirectBytes = 4 * 1024 * 1024;
const directTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

const uploadResponseSchema = z.object({
  asset: z.object({
    id: z.string(),
    url: z.string(),
    fileName: z.string(),
    width: z.number(),
    height: z.number(),
    widths: z.array(z.number()),
  }),
});

export type UploadImageResult = { ok: true; asset: UploadedAsset } | { ok: false; error: string };

async function prepareImage({ file }: { file: File }) {
  if (directTypes.has(file.type) && file.size <= maxDirectBytes) {
    return { ok: true as const, blob: file, name: file.name };
  }
  const { preparePhotoFile } = await import(
    "@/features/gallery/manage-view/prepare-photo-file/prepare-photo-file"
  );
  const prepared = await preparePhotoFile({ file });
  if (!prepared.ok) return prepared;
  return {
    ok: true as const,
    blob: prepared.blob,
    name: `${file.name.replace(/\.[^.]+$/, "") || "image"}.jpg`,
  };
}

async function readError({ response }: { response: Response }) {
  const body: unknown = await response.json().catch(() => null);
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return `画像を送れませんでした（${response.status}）`;
}

export async function uploadImage({ file }: { file: File }): Promise<UploadImageResult> {
  try {
    const prepared = await prepareImage({ file });
    if (!prepared.ok) return prepared;
    const formData = new FormData();
    formData.append("file", prepared.blob, prepared.name);
    const response = await fetch("/api/blog/assets", { method: "POST", body: formData });
    if (!response.ok) return { ok: false, error: await readError({ response }) };
    const parsed = uploadResponseSchema.safeParse(await response.json());
    if (!parsed.success) return { ok: false, error: "画像の保存結果を読み取れませんでした" };
    return { ok: true, asset: parsed.data.asset };
  } catch {
    return { ok: false, error: "通信できませんでした" };
  }
}
