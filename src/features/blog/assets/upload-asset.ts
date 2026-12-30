import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { blogAsset } from "@/db/schema/blog";
import type { UploadedAsset } from "@/features/blog/assets/asset-url";
import { createEncryptionKey, encryptAsset } from "@/features/blog/assets/encrypt-asset";
import { toUploadedAsset } from "@/features/blog/assets/find-assets";
import { describeError } from "@/features/blog/describe-error";
import type { BlogActor, BlogResult } from "@/features/blog/model";
import { processPhoto } from "@/features/gallery/process-photo/process-photo";
import type { GalleryStorage } from "@/features/gallery/storage/gallery-storage";
import { resolveGalleryStorage } from "@/features/gallery/storage/resolve-gallery-storage";
import { MAX_PHOTO_BYTES } from "@/features/gallery/upload-photo/upload-photo";

const SAVE_FAILED = {
  ok: false,
  code: "unavailable",
  error: "画像を保存できませんでした。時間をおいてやり直してください。",
} as const;

async function findByHash({ userId, contentHash }: { userId: string; contentHash: string }) {
  const [row] = await db
    .select()
    .from(blogAsset)
    .where(and(eq(blogAsset.userId, userId), eq(blogAsset.contentHash, contentHash)));
  return row ?? null;
}

async function removeObjects({ storage, keys }: { storage: GalleryStorage; keys: string[] }) {
  await storage.remove({ keys }).catch((error) => {
    console.error("使わない画像のファイルを消せませんでした", {
      keys,
      reason: describeError({ error }),
    });
  });
}

/** 同じ画像の再送には、前に保存したものを返す。 */
export async function uploadAsset({
  actor,
  file,
}: {
  actor: BlogActor;
  file: File;
}): Promise<BlogResult<UploadedAsset>> {
  if (file.size > MAX_PHOTO_BYTES) {
    return { ok: false, code: "invalid", error: "画像は 4.5MB 以下にしてください" };
  }
  const input = Buffer.from(await file.arrayBuffer());
  const { userId } = actor;
  const contentHash = createHash("sha256").update(input).digest("hex");

  try {
    const existing = await findByHash({ userId, contentHash });
    if (existing) return { ok: true, value: toUploadedAsset(existing) };
  } catch (error) {
    console.error("保存済みの画像を確認できませんでした", describeError({ error }));
    return SAVE_FAILED;
  }

  const storageResult = resolveGalleryStorage();
  if (!storageResult.ok) return { ok: false, code: "unavailable", error: storageResult.error };
  const { storage } = storageResult;

  const processed = await processPhoto({ input });
  if (!processed.ok) return { ok: false, code: "invalid", error: processed.error };

  const id = crypto.randomUUID();
  const encryptionKey = createEncryptionKey();
  const variants = processed.variants.map(({ width, height, body }) => ({
    stored: { key: `blog/${id}/${width}.bin`, width, height },
    body,
  }));
  const keys = variants.map(({ stored }) => stored.key);
  const largest = variants[variants.length - 1].stored;

  // 1 つ失敗しても残りの書き込みは続いているので、全部が終わってから片付ける
  const writes = await Promise.allSettled(
    variants.map(({ stored, body }) =>
      storage.put({
        key: stored.key,
        body: encryptAsset({ body, encryptionKey, objectKey: stored.key }),
        contentType: "application/octet-stream",
      }),
    ),
  );
  const failedWrite = writes.find((write) => write.status === "rejected");
  if (failedWrite) {
    console.error("画像のファイルを置けませんでした", describeError({ error: failedWrite.reason }));
    await removeObjects({ storage, keys });
    return SAVE_FAILED;
  }

  try {
    await db
      .insert(blogAsset)
      .values({
        id,
        userId,
        contentHash,
        // PostgreSQL の text は NUL を受け付けない
        fileName: file.name.replace(/\p{Cc}/gu, "").slice(0, 200) || "image",
        width: largest.width,
        height: largest.height,
        variants: variants.map(({ stored }) => stored),
        encryptionKey,
      })
      .onConflictDoNothing({ target: [blogAsset.userId, blogAsset.contentHash] });
  } catch (error) {
    console.error("画像の記録に失敗しました", describeError({ error }));
  }

  // 応答を受け取れなかっただけで行はできていることがあるので、残った行を見て決める。
  // 行があるのにファイルを消すと、同じ画像を送り直しても直らない。
  let saved: typeof blogAsset.$inferSelect | null;
  try {
    saved = await findByHash({ userId, contentHash });
  } catch (error) {
    console.error("画像の記録を確認できないため、ファイルを残しました", {
      keys,
      reason: describeError({ error }),
    });
    return SAVE_FAILED;
  }
  if (saved?.id !== id) await removeObjects({ storage, keys });
  return saved ? { ok: true, value: toUploadedAsset(saved) } : SAVE_FAILED;
}
