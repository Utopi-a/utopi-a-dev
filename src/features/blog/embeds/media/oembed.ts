import { z } from "zod";
import type { Embed } from "./embed-card";

const MAX_BYTES = 100_000;

type OEmbedRequest = {
  endpoint: string;
  /** 問い合わせに使う公開 URL。秘密の値を送らないよう、query と hash を含めない */
  pageUrl: string;
  /** 応答の HTML はそのまま使わず、ID だけを取り出して埋め込み URL を組み立てる。 */
  findEmbed: (html: string) => Embed | null;
};

type FindRequest = (url: URL) => OEmbedRequest | null;

/** 利用者名の位置に来る、サイト自身のページ */
const speakerDeckPages = new Set(["c", "features", "p", "player"]);
const slideSharePages = new Set(["category", "developers", "explore", "slideshow"]);

const findSpeakerDeck: FindRequest = ({ pathname, searchParams }) => {
  const [, user, slug] = /^\/([\w-]+)\/([\w-]+)\/?$/.exec(pathname) ?? [];
  if (!user || speakerDeckPages.has(user)) return null;
  const slide = /^[1-9]\d{0,3}$/.exec(searchParams.get("slide") ?? "")?.[0];
  return {
    endpoint: "https://speakerdeck.com/oembed.json",
    pageUrl: `https://speakerdeck.com/${user}/${slug}`,
    findEmbed: (html) => {
      const id =
        /^<iframe(?=\s)[^<>]*?\ssrc="https:\/\/speakerdeck\.com\/player\/([\da-f]{24,32})"/.exec(
          html,
        )?.[1];
      if (!id) return null;
      return {
        provider: "Speaker Deck",
        title: "Speaker Deck の資料",
        src: `https://speakerdeck.com/player/${id}${slide ? `?slide=${slide}` : ""}`,
        size: "landscape",
      };
    },
  };
};

function buildSlideShareEmbed({ path }: { path: string }): Embed {
  return {
    provider: "SlideShare",
    title: "SlideShare の資料",
    src: `https://www.slideshare.net/slideshow/embed_code/${path}`,
    size: "landscape",
  };
}

/** 今の共有 URL は oEmbed が 404 を返す。末尾の番号だけで公式の埋め込みを開けるので、通信も要らない。 */
export function findNumberedSlideShare({ hostname, pathname }: URL): Embed | null {
  if (!slideShareHosts.includes(hostname)) return null;
  const id = /^\/slideshow\/[^/]+\/([1-9]\d{0,11})\/?$/.exec(pathname)?.[1];
  return id ? buildSlideShareEmbed({ path: id }) : null;
}

const findSlideShare: FindRequest = ({ pathname }) => {
  const [, user, slug] = /^\/([\w-]+)\/([^/]+)\/?$/.exec(pathname) ?? [];
  if (!user || slideSharePages.has(user)) return null;
  return {
    endpoint: "https://www.slideshare.net/api/oembed/2",
    pageUrl: `https://www.slideshare.net/${user}/${slug}`,
    findEmbed: (html) => {
      const key =
        /^<iframe src="https:\/\/www\.slideshare\.net\/slideshow\/embed_code\/key\/([A-Za-z\d]{8,32})"/.exec(
          html,
        )?.[1];
      return key ? buildSlideShareEmbed({ path: `key/${key}` }) : null;
    },
  };
};

const findBluesky: FindRequest = ({ pathname }) => {
  const [, handle, postId] =
    /^\/profile\/((?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z](?:[a-z\d-]{0,61}[a-z\d])?)\/post\/([a-z2-7]{13})\/?$/i.exec(
      pathname,
    ) ?? [];
  if (!handle || handle.length > 253) return null;
  return {
    endpoint: "https://embed.bsky.app/oembed",
    pageUrl: `https://bsky.app/profile/${handle.toLowerCase()}/post/${postId}`,
    findEmbed: (html) => {
      const [, did, returnedId] =
        /^<blockquote class="bluesky-embed" data-bluesky-uri="at:\/\/(did:plc:[a-z2-7]{24})\/app\.bsky\.feed\.post\/([a-z2-7]{13})"/.exec(
          html,
        ) ?? [];
      if (!did || returnedId !== postId) return null;
      return {
        provider: "Bluesky",
        title: "Bluesky の投稿",
        src: `https://embed.bsky.app/embed/${did}/app.bsky.feed.post/${postId}`,
        size: 500,
      };
    },
  };
};

const slideShareHosts = ["www", "de", "es", "fr", "pt"].map((name) => `${name}.slideshare.net`);

const requestFinders = new Map<string, FindRequest>([
  ["speakerdeck.com", findSpeakerDeck],
  ["bsky.app", findBluesky],
  ...slideShareHosts.map((host) => [host, findSlideShare] as const),
]);

function parseHref(href: string) {
  const url = URL.parse(href);
  return url?.protocol === "https:" && !url.port && !url.username && !url.password ? url : null;
}

function findRequest(url: URL) {
  return requestFinders.get(url.hostname)?.(url) ?? null;
}

const oEmbedResponse = z.object({ html: z.string() });

async function readJson({ response }: { response: Response }): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("oEmbed response is empty");
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    bytes += chunk.value.byteLength;
    if (bytes > MAX_BYTES) {
      await reader.cancel();
      throw new Error("oEmbed response is too large");
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

/** getOEmbed で埋め込みにできる見込みのある URL かを、通信せずに判定する。 */
export function supportsOEmbed(href: string): boolean {
  const url = parseHref(href);
  return url !== null && (findNumberedSlideShare(url) ?? findRequest(url)) !== null;
}

/**
 * 共有 URL だけでは埋め込み URL が決まらないサービスの iframe を、公式の oEmbed で求める。サーバー専用。
 * 対応しない URL と公開されていないページは null。一時的な失敗は、null と一緒に保存されないように例外にする。
 */
export async function getOEmbed({
  href,
  signal,
}: {
  href: string;
  signal: AbortSignal;
}): Promise<Embed | null> {
  const url = parseHref(href);
  if (!url) return null;
  const numbered = findNumberedSlideShare(url);
  if (numbered) return numbered;
  const request = findRequest(url);
  if (!request) return null;

  const query = new URLSearchParams({ url: request.pageUrl, format: "json" });
  const response = await fetch(`${request.endpoint}?${query}`, {
    headers: { accept: "application/json" },
    redirect: "error",
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    await response.body?.cancel();
    if ([400, 401, 403, 404, 410].includes(response.status)) return null;
    throw new Error(`oEmbed responded with ${response.status}`);
  }
  const { html } = oEmbedResponse.parse(await readJson({ response }));
  return request.findEmbed(html);
}
