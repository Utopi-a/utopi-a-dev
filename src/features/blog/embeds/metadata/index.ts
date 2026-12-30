import { unstable_cache } from "next/cache";
import { fetchHtml } from "./fetch-html";
import { type LinkMetadata, parseLinkMetadata } from "./parse-link-metadata";
import { parsePageUrl } from "./public-url";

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
  async (href: string): Promise<LinkMetadata> => {
    // 枠を待つ時間も期限に含め、リンクが多い記事でも表示を待たせる時間を一定にする
    const signal = AbortSignal.timeout(DEADLINE_MS);
    return withSlot(async () => {
      signal.throwIfAborted();
      const { html, url } = await fetchHtml({ url: new URL(href), signal });
      const metadata = parseLinkMetadata({ html, url });
      if (!metadata) throw new Error("page has no metadata");
      return metadata;
    });
  },
  ["blog-link-metadata"],
  { revalidate: 86_400 },
);

type Remembered = { result: Promise<LinkMetadata | null>; expiresAt: number };
const remembered = new Map<string, Remembered>();

function remember({ href }: { href: string }): Remembered {
  const entry: Remembered = {
    expiresAt: Number.POSITIVE_INFINITY,
    result: loadMetadata(href)
      .catch(() => null)
      .then((metadata) => {
        entry.expiresAt = Date.now() + (metadata ? SUCCESS_TTL_MS : FAILURE_TTL_MS);
        return metadata;
      }),
  };
  remembered.delete(href);
  remembered.set(href, entry);
  const oldest = remembered.keys().next();
  if (remembered.size > MAX_REMEMBERED && !oldest.done) remembered.delete(oldest.value);
  return entry;
}

/**
 * 公開中の記事に書かれたリンクのカード用の情報。サーバー専用で、取得できなければ null を返す。
 * 相手のサイトへ実際にアクセスするので、下書きの URL は渡さない。
 */
export async function getLinkMetadata({ href }: { href: string }): Promise<LinkMetadata | null> {
  const url = parsePageUrl({ href });
  if (!url) return null;
  url.hash = "";
  const known = remembered.get(url.href);
  const entry = known && known.expiresAt > Date.now() ? known : remember({ href: url.href });
  return entry.result;
}
