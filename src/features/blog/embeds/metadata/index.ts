import { unstable_cache } from "next/cache";
import type { Embed } from "../media/embed-card";
import { getOEmbed, supportsOEmbed } from "../media/oembed";

import { fetchHtml } from "./fetch-html";
import { type LinkMetadata, parseLinkMetadata } from "./parse-link-metadata";
import { parsePageUrl } from "./public-url";

type LinkPreview = LinkMetadata & { embed?: Embed };

const DEADLINE_MS = 5_000;
const MAX_CONCURRENT = 6;
const MAX_REMEMBERED = 200;
const SUCCESS_TTL_MS = 60 * 60 * 1000;
const FAILURE_TTL_MS = 5 * 60 * 1000;

let running = 0;
const waiting: (() => void)[] = [];

async function withSlot<T>(run: () => Promise<T>): Promise<T> {
  if (running < MAX_CONCURRENT) running++;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await run();
  } finally {
    // 待ちがいれば枠をそのまま渡す。running を減らすと、間に来た要求が割り込んで上限を超える
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

// 取得できないときは例外にする。null を返すと、一時的な失敗が前回の結果を上書きして 1 日残る
const loadMetadata = unstable_cache(
  async (href: string, embed: boolean): Promise<LinkPreview> => {
    // 枠を待つ時間も期限に含め、リンクが多い記事でも表示を待たせる時間を一定にする
    const signal = AbortSignal.timeout(DEADLINE_MS);
    return withSlot(async () => {
      signal.throwIfAborted();
      if (embed) {
        // 一時的な失敗は外側で扱い、代わりのカードを 1 日キャッシュしない
        const player = await getOEmbed({ href, signal });
        if (player) return { embed: player };
        signal.throwIfAborted();
      }
      const { html, url } = await fetchHtml({ url: new URL(href), signal });
      const metadata = parseLinkMetadata({ html, url });
      if (!metadata) throw new Error("page has no metadata");
      return metadata;
    });
  },
  ["blog-link-metadata"],
  { revalidate: 86_400 },
);

type Remembered = { result: Promise<LinkPreview | null>; expiresAt: number };
const remembered = new Map<string, Remembered>();

function remember({ href, key, embed }: { href: string; key: string; embed: boolean }): Remembered {
  const entry: Remembered = {
    expiresAt: Number.POSITIVE_INFINITY,
    result: loadMetadata(href, embed)
      .catch(() => null)
      .then((metadata) => {
        entry.expiresAt = Date.now() + (metadata ? SUCCESS_TTL_MS : FAILURE_TTL_MS);
        return metadata;
      }),
  };
  remembered.delete(key);
  remembered.set(key, entry);
  const oldest = remembered.keys().next();
  if (remembered.size > MAX_REMEMBERED && !oldest.done) remembered.delete(oldest.value);
  return entry;
}

/**
 * 公開中の記事に書かれたリンクのカード用の情報。サーバー専用で、取得できなければ null を返す。
 * 相手のサイトへ実際にアクセスするので、下書きの URL は渡さない。
 */
export async function getLinkMetadata({
  href,
  preferCard = false,
}: {
  href: string;
  preferCard?: boolean;
}): Promise<LinkPreview | null> {
  const url = parsePageUrl({ href });
  if (!url) return null;
  url.hash = "";
  const embed = !preferCard && supportsOEmbed(url.href);
  const key = embed ? `embed:${url.href}` : url.href;
  const known = remembered.get(key);
  const entry =
    known && known.expiresAt > Date.now() ? known : remember({ href: url.href, key, embed });
  return entry.result;
}
