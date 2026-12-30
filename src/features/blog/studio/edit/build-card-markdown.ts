import { findImageAssetId } from "@/features/blog/markdown/media-url";
import { parseMarkdown } from "@/features/blog/markdown/parse-markdown";

export const MAX_CARD_URL_LENGTH = 2000;
export const MAX_CARD_TITLE_LENGTH = 200;

export type CardInput = { url: string; title: string; isAd: boolean; photoUrl?: string };

type SharedLink = Pick<CardInput, "url" | "title">;

type CardMarkdown =
  | { ok: true; markdown: string }
  | { ok: false; field: "url" | "title"; error: string };

/** 題名、写真、広告の指定が無ければ URL だけを返し、公式の埋め込みになるかは表示側に任せる。 */
export function buildCardMarkdown({
  url: rawUrl,
  title: rawTitle,
  isAd,
  photoUrl,
}: CardInput): CardMarkdown {
  const url = rawUrl.trim();
  const title = rawTitle.replace(/[\s\p{Cc}]+/gu, " ").trim();
  const error = findUrlError({ url });
  if (error) return { ok: false, field: "url", error };
  if (title.length > MAX_CARD_TITLE_LENGTH)
    return { ok: false, field: "title", error: "題名が長すぎます" };
  if (title || isAd || photoUrl) {
    const text = escapeTitle({ title });
    const label = photoUrl && findImageAssetId(photoUrl) ? `![${text}](${photoUrl})` : text;
    return {
      ok: true,
      markdown: `::${isAd ? "ad" : "card"}[${label}](<${url}>)`,
    };
  }
  return { ok: true, markdown: isLinkedAsIs({ url }) ? url : `<${url}>` };
}

export function toCardInput({ selection }: { selection: string }): CardInput {
  const shared = parseSharedText({ text: selection });
  if (shared) return { ...shared, isAd: false };
  const text = selection.trim();
  const isTitle =
    !text.includes("\n") && text.length <= MAX_CARD_TITLE_LENGTH && !/https?:\/\//i.test(text);
  return { url: "", title: isTitle ? text : "", isAd: false };
}

/**
 * URL 欄への貼り付けを URL と題名に分ける。通常の貼り付けに任せるときは null を返す。
 * filledTitle は前に自動で入れた題名で、書き換えられていなければ新しい題名に替える。
 */
export function splitPastedCard({
  text,
  title,
  filledTitle,
}: {
  text: string;
  title: string;
  filledTitle: string;
}): SharedLink | null {
  const shared = parseSharedText({ text });
  if (!shared) return null;
  const isTitleKept = title.trim() !== "" && title !== filledTitle;
  if (!shared.title && (isTitleKept || !title)) return null;
  return { url: shared.url, title: isTitleKept ? title : shared.title };
}

/** 空白で区切られた URL が 1 種類だけのとき、残りの文字を題名とみなす。 */
function parseSharedText({ text }: { text: string }): SharedLink | null {
  const words = text.trim().split(/\s+/);
  const isUrl = (word: string) => /^https?:\/\/\S/i.test(word);
  const [url, ...otherUrls] = new Set(words.filter(isUrl));
  const title = words.filter((word) => !isUrl(word)).join(" ");
  if (!url || otherUrls.length > 0 || /https?:\/\//i.test(title)) return null;
  return { url, title };
}

function findUrlError({ url }: { url: string }) {
  if (!/^https:\/\/[^/?#]/i.test(url) || !URL.canParse(url)) {
    return "https:// で始まる URL を入れてください";
  }
  const { username, password } = new URL(url);
  if (username || password) return "ユーザー名やパスワードを含む URL は使えません";
  if (url.length > MAX_CARD_URL_LENGTH) return "URL が長すぎます";
  // `&amp;` のような文字参照は、Markdown の解釈で別の文字に変わる
  if (/[\s\p{Cc}\p{Cf}<>"`\\]|&#?\w+;/u.test(url)) return "URL に使えない文字が入っています";
  return null;
}

/** 末尾の句読点などは、URL だけを書いた自動リンクから外れる。 */
function isLinkedAsIs({ url }: { url: string }) {
  const [paragraph, ...rest] = parseMarkdown({ body: url }).children;
  if (paragraph?.type !== "paragraph" || rest.length > 0) return false;
  const [link, ...others] = paragraph.children;
  return link?.type === "link" && link.url === url && others.length === 0;
}

function escapeTitle({ title }: { title: string }) {
  return (
    title
      .replace(/[\\[\]*_`~<>&$@]/g, "\\$&")
      // 題名の中の URL が自動リンクになると、外側のリンクが成り立たない
      .replace(/:(?=\/\/)/g, "\\:")
      .replace(/(?<=www)\./gi, "\\.")
  );
}
