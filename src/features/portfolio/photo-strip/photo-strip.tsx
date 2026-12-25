import Link from "next/link";
import type { CSSProperties } from "react";
import { photoAltText, photoSrcSet } from "@/features/gallery/gallery-view/photo-text";
import { listGalleryPhotos } from "@/features/gallery/list-photos/list-photos";
import "./photo-strip.css";

const PHOTO_COUNT = 4;
const PHOTO_TIMEOUT_MILLISECONDS = 3000;

// 接続エラーは message や input に接続文字列（パスワード入り）を含むことがあるので、code だけを取り出す。
// Drizzle は接続エラーを cause に包んで投げる
function findErrorCode(error: unknown) {
  const { code: ownCode, cause } = error as { code?: unknown; cause?: { code?: unknown } };
  const code = ownCode ?? cause?.code;
  return typeof code === "string" ? code : "不明";
}

async function findRecentPhotos() {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    // DB が応答しないと接続待ちが 30 秒続き、その間ページの読み込みが終わらないので、先に打ち切る
    const photos = await Promise.race([
      listGalleryPhotos(),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(Object.assign(new Error(), { code: "PHOTO_TIMEOUT" })),
          PHOTO_TIMEOUT_MILLISECONDS,
        );
      }),
    ]);
    return photos.slice(0, PHOTO_COUNT);
  } catch (error) {
    // ホームは DB がなくても開けるようにする。写真の節だけ出さず、エラーの種類だけをログに残す
    console.error("ホームの写真を読み込めませんでした", findErrorCode(error));
    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}

/** 新しい写真を、切り抜かずに高さをそろえて 1 列に並べる。写真がなければ節ごと出さない */
export async function PhotoStrip() {
  const photos = await findRecentPhotos();
  if (photos.length === 0) {
    return null;
  }

  return (
    <section className="home-section site-container">
      <div className="home-section-head">
        <h2 className="home-heading">写真</h2>
        <Link href="/gallery" prefetch={false} className="pf-text-link">
          すべての写真を見る
        </Link>
      </div>
      <ul className="photo-strip">
        {photos.map((photo) => (
          <li key={photo.id} style={{ "--ratio": photo.width / photo.height } as CSSProperties}>
            <Link href={`/gallery?photo=${encodeURIComponent(photo.id)}`} prefetch={false}>
              {/* biome-ignore lint/performance/noImgElement: 投稿時に作った各サイズを R2 から直接配信している */}
              <img
                src={photo.variants[0].url}
                srcSet={photoSrcSet({ photo })}
                sizes="(min-width: 40rem) 40vw, 80vw"
                width={photo.width}
                height={photo.height}
                alt={photoAltText({ photo })}
                loading="lazy"
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
