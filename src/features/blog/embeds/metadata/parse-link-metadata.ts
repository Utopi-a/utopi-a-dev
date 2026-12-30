import { Parser } from "htmlparser2";
import { parsePublicUrl } from "./public-url";

export type LinkMetadata = {
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
};

const TITLE_KEYS = ["og:title", "twitter:title"];
const DESCRIPTION_KEYS = ["og:description", "twitter:description", "description"];
const IMAGE_KEYS = ["og:image:secure_url", "og:image", "og:image:url", "twitter:image"];
const SITE_NAME_KEYS = ["og:site_name"];
const MAX_CONTENTS_PER_KEY = 5;
const MAX_DEPTH = 500;

function cleanText({ text, maxLength }: { text: string; maxLength: number }): string | undefined {
  const cleaned = text
    // 書字方向の制御文字は、カードの外の文字の並びまで変える
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();
  const characters = [...cleaned];
  if (characters.length <= maxLength) return cleaned || undefined;
  return `${characters.slice(0, maxLength - 1).join("")}…`;
}

function readTags({ html }: { html: string }) {
  const metas = new Map<string, string[]>(
    [...TITLE_KEYS, ...DESCRIPTION_KEYS, ...IMAGE_KEYS, ...SITE_NAME_KEYS].map((key) => [key, []]),
  );
  let title = "";
  let isInTitle = false;
  let hasReadTitle = false;
  let depth = 0;
  const parser = new Parser({
    onopentag(name, attributes) {
      depth++;
      // Parser は入れ子の深さの 2 乗で遅くなり、同期処理なので期限でも止まらない。そこまでに読めた分を使う
      if (depth > MAX_DEPTH) parser.pause();
      if (name === "title") isInTitle = !hasReadTitle;
      // body の title は SVG の説明で、ページの題名ではない
      if (name === "body") hasReadTitle = true;
      if (name !== "meta") return;
      const key = (attributes.property ?? attributes.name)?.trim().toLowerCase();
      const contents = metas.get(key ?? "");
      const content = attributes.content?.trim();
      if (contents && content && contents.length < MAX_CONTENTS_PER_KEY) contents.push(content);
    },
    ontext(text) {
      if (isInTitle) title += text;
    },
    onclosetag(name) {
      depth--;
      if (name !== "title" || !isInTitle) return;
      isInTitle = false;
      hasReadTitle = true;
    },
  });
  parser.end(html);
  return { metas, title };
}

/** カードに出せる情報が無ければ null。image は https の公開 URL だけを返す。 */
export function parseLinkMetadata({ html, url }: { html: string; url: URL }): LinkMetadata | null {
  const { metas, title: titleTag } = readTags({ html });
  const findText = ({ keys, maxLength }: { keys: string[]; maxLength: number }) => {
    for (const key of keys) {
      for (const text of metas.get(key) ?? []) {
        const cleaned = cleanText({ text, maxLength });
        if (cleaned) return cleaned;
      }
    }
  };
  const title =
    findText({ keys: TITLE_KEYS, maxLength: 200 }) ?? cleanText({ text: titleTag, maxLength: 200 });
  const description = findText({
    keys: DESCRIPTION_KEYS,
    maxLength: 300,
  });
  const image = IMAGE_KEYS.flatMap((key) => metas.get(key) ?? [])
    .map((href) => parsePublicUrl({ href, base: url })?.href)
    .find((href) => href !== undefined);
  const siteName = findText({ keys: SITE_NAME_KEYS, maxLength: 80 });
  if (!title && !description && !image) return null;
  return {
    ...(title && { title }),
    ...(description && { description }),
    ...(image && { image }),
    ...(siteName && { siteName }),
  };
}
