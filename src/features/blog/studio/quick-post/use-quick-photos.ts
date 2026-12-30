"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { buildAssetUrl } from "@/features/blog/assets/asset-url";
import { uploadImage } from "../edit/upload-image";
import type { QuickPhoto } from "./quick-draft";

type PhotoUpload =
  | { type: "uploading"; file: File }
  | { type: "failed"; file: File; error: string }
  | { type: "uploaded"; assetId: string };

export type PhotoItem = { key: string; alt: string; previewUrl: string; upload: PhotoUpload };

export function toUploadedPhotos({ items }: { items: PhotoItem[] }): QuickPhoto[] {
  return items.flatMap(({ alt, upload }) =>
    upload.type === "uploaded" ? [{ assetId: upload.assetId, alt }] : [],
  );
}

function releasePreview({ item }: { item: PhotoItem }) {
  if (item.previewUrl.startsWith("blob:")) URL.revokeObjectURL(item.previewUrl);
}

/** 短文に添える写真。送信中のものも並び順を保って持ち、変わるたびに onChange で知らせる。 */
export function useQuickPhotos({ onChange }: { onChange: (items: PhotoItem[]) => void }) {
  const [items, setItems] = useState<PhotoItem[]>([]);
  const itemsRef = useRef<PhotoItem[]>([]);
  const onChangeRef = useRef(onChange);
  // 大きな canvas を同時に持つと iOS で失敗するので、1 枚ずつ送る
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const update = useCallback((next: PhotoItem[]) => {
    itemsRef.current = next;
    setItems(next);
    onChangeRef.current(next);
  }, []);

  const patch = useCallback(
    ({ key, ...values }: { key: string } & Partial<PhotoItem>) => {
      update(itemsRef.current.map((item) => (item.key === key ? { ...item, ...values } : item)));
    },
    [update],
  );

  const upload = useCallback(
    ({ key, file }: { key: string; file: File }) => {
      const find = () => itemsRef.current.find((item) => item.key === key);
      queueRef.current = queueRef.current.then(async () => {
        if (!find()) return;
        const result = await uploadImage({ file });
        const item = find();
        if (!item) return;
        if (!result.ok) {
          patch({ key, upload: { type: "failed", file, error: result.error } });
          return;
        }
        // HEIC は選んだ画像のままでは表示できないブラウザがある
        releasePreview({ item });
        patch({
          key,
          previewUrl: result.asset.url,
          upload: { type: "uploaded", assetId: result.asset.id },
        });
      });
    },
    [patch],
  );

  const add = useCallback(
    ({ files }: { files: File[] }) => {
      const added = files.map((file) => ({ key: crypto.randomUUID(), file }));
      update([
        ...itemsRef.current,
        ...added.map(({ key, file }) => ({
          key,
          alt: "",
          previewUrl: URL.createObjectURL(file),
          upload: { type: "uploading" as const, file },
        })),
      ]);
      for (const { key, file } of added) upload({ key, file });
    },
    [update, upload],
  );

  const retry = useCallback(
    ({ key }: { key: string }) => {
      const item = itemsRef.current.find((candidate) => candidate.key === key);
      if (item?.upload.type !== "failed") return;
      const { file } = item.upload;
      patch({ key, upload: { type: "uploading", file } });
      upload({ key, file });
    },
    [patch, upload],
  );

  const remove = useCallback(
    ({ key }: { key: string }) => {
      const item = itemsRef.current.find((candidate) => candidate.key === key);
      if (item) releasePreview({ item });
      update(itemsRef.current.filter((candidate) => candidate.key !== key));
    },
    [update],
  );

  /** 保存済みの写真に入れ替える。端末の書きかけや、取り消した投稿を戻すときに使う。 */
  const reset = useCallback(({ photos }: { photos: QuickPhoto[] }) => {
    for (const item of itemsRef.current) releasePreview({ item });
    itemsRef.current = photos.map(({ assetId, alt }) => ({
      key: crypto.randomUUID(),
      alt,
      previewUrl: buildAssetUrl({ id: assetId }),
      upload: { type: "uploaded", assetId },
    }));
    setItems(itemsRef.current);
  }, []);

  const setAlt = useCallback(
    ({ key, alt }: { key: string; alt: string }) => patch({ key, alt }),
    [patch],
  );

  return { items, itemsRef, add, retry, remove, reset, setAlt };
}
