import { toPlainText } from "@/features/blog/markdown/plain-text";
import { renderPost } from "@/features/blog/render-post/render-post";

async function renderShort({ postId, body }: { postId: string; body: string }) {
  try {
    return (await renderPost({ kind: "short", body, postId })).content;
  } catch {
    // 画像や商品を読めない 1 件のために、一覧全体を失敗させない
    console.error("[blog] failed to render a short post");
    return <p>{toPlainText({ body })}</p>;
  }
}

export async function ShortBody({ postId, body }: { postId: string; body: string }) {
  return <div className="blog-prose">{await renderShort({ postId, body })}</div>;
}
