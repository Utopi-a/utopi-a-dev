import { toPlainText } from "@/features/blog/markdown/plain-text";
import type { PublicPostSummary } from "@/features/blog/model";

// ビルドした場所と見る人の地域で日付がずれないよう、表示のタイムゾーンを固定する
const blogDateFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "long",
  day: "numeric",
});

export function formatBlogDate({ date }: { date: string }) {
  return blogDateFormat.format(new Date(date));
}

function truncate({ text, length }: { text: string; length: number }) {
  const characters = [...text.replace(/\s+/g, " ").trim()];
  if (characters.length <= length) return characters.join("");
  return `${characters.slice(0, length).join("").trimEnd()}…`;
}

/** 題名の無い短文は、本文の書き出しで呼ぶ。画像だけの短文は日付で呼ぶ。 */
export function getPostTitle({
  post,
}: {
  post: Pick<PublicPostSummary, "title" | "publishedAt"> & { body: string };
}) {
  return (
    post.title ||
    truncate({ text: toPlainText({ body: post.body }), length: 40 }) ||
    formatBlogDate({ date: post.publishedAt })
  );
}

export function getPostDescription({ post }: { post: { excerpt: string; body: string } }) {
  return truncate({ text: post.excerpt || toPlainText({ body: post.body }), length: 120 });
}
