import { parseMarkdown } from "@/features/blog/markdown/parse-markdown";

export const MAX_CARD_URL_LENGTH = 2000;
export const MAX_CARD_TITLE_LENGTH = 200;

export type CardInput = { url: string; title: string; isAd: boolean };

type CardMarkdown =
  | { ok: true; markdown: string }
  | { ok: false; field: "url" | "title"; error: string };

/** 題名も広告の指定も無ければ URL だけを返し、公式の埋め込みになるかは表示側に任せる。 */
export function buildCardMarkdown({ url: rawUrl, title: rawTitle, isAd }: CardInput): CardMarkdown {
  const url = rawUrl.trim();
  const title = rawTitle.replace(/[\s\p{Cc}]+/gu, " ").trim();
  const error = findUrlError({ url });
  if (error) return { ok: false, field: "url", error };
  if (title.length > MAX_CARD_TITLE_LENGTH)
    return { ok: false, field: "title", error: "題名が長すぎます" };
  if (title || isAd) {
    return {
      ok: true,
      markdown: `::${isAd ? "ad" : "card"}[${escapeTitle({ title })}](<${url}>)`,
    };
  }
  return { ok: true, markdown: isLinkedAsIs({ url }) ? url : `<${url}>` };
}

export function toCardInput({ selection }: { selection: string }): CardInput {
  const text = selection.trim();
  if (/^https?:\/\/\S+$/i.test(text)) return { url: text, title: "", isAd: false };
  const isTitle = !text.includes("\n") && text.length <= MAX_CARD_TITLE_LENGTH;
  return { url: "", title: isTitle ? text : "", isAd: false };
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
