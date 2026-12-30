import { lookup } from "node:dns";
import type { IncomingMessage } from "node:http";
import { request } from "node:https";
import type { LookupFunction } from "node:net";
import { pipeline, type Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { isPublicAddress, parsePageUrl } from "./public-url";

const MAX_REDIRECTS = 3;
const MAX_BYTES = 1_000_000;
const CHARSET_SNIFF_BYTES = 4_096;

// 検査した応答がそのまま接続先になるので、検査の後で DNS の答えを変えられても影響しない
const lookupPublicAddress: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, []);
    const [first] = addresses;
    if (!first || !addresses.every(isPublicAddress)) {
      return callback(new Error("host does not resolve to public addresses only"), []);
    }
    if (options.all) callback(null, addresses);
    else callback(null, first.address, first.family);
  });
};

function openResponse({ url, signal }: { url: URL; signal: AbortSignal }) {
  return new Promise<IncomingMessage>((resolve, reject) => {
    request(
      url,
      {
        // 共有の agent は、別の処理が検査せずに開いた接続を使い回すことがある
        agent: false,
        lookup: lookupPublicAddress,
        signal,
        headers: {
          accept: "text/html,application/xhtml+xml",
          "accept-encoding": "gzip, deflate, br",
          "accept-language": "ja,en;q=0.5",
          "user-agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)",
        },
      },
      resolve,
    )
      .on("error", reject)
      .end();
  });
}

function decompress({ response }: { response: IncomingMessage }): Readable {
  const encoding = response.headers["content-encoding"]?.trim().toLowerCase() ?? "identity";
  if (encoding === "identity") return response;
  const decoder =
    encoding === "gzip"
      ? createGunzip()
      : encoding === "br"
        ? createBrotliDecompress()
        : encoding === "deflate"
          ? createInflate()
          : null;
  if (!decoder) throw new Error("unsupported content encoding");
  // エラーは decoder を読む側に伝わる
  return pipeline(response, decoder, () => {});
}

// metadata は先頭にあるので、大きいページは失敗にせず上限までを使う
async function readBody({ response }: { response: IncomingMessage }): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of decompress({ response }) as AsyncIterable<Buffer>) {
    chunks.push(chunk);
    bytes += chunk.byteLength;
    if (bytes >= MAX_BYTES) break;
  }
  return Buffer.concat(chunks).subarray(0, MAX_BYTES);
}

// 国内の商品ページには EUC-JP や Shift_JIS が残っている
function decodeHtml({ body, contentType }: { body: Buffer; contentType: string }): string {
  const head = body.subarray(0, CHARSET_SNIFF_BYTES).toString("latin1");
  const charset =
    /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]{0,200}charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1] ??
    "utf-8";
  return new TextDecoder(charset).decode(body);
}

/** 転送先も毎回検査しながら HTML を読む。HTML を得られなければ例外を投げる。url は転送後の URL。 */
export async function fetchHtml({
  url,
  signal,
}: {
  url: URL;
  signal: AbortSignal;
}): Promise<{ html: string; url: URL }> {
  let current = url;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const response = await openResponse({ url: current, signal });
    try {
      const { statusCode = 0, headers } = response;
      if (statusCode >= 300 && statusCode < 400) {
        const next = parsePageUrl({ href: headers.location ?? "", base: current });
        if (!headers.location || !next) throw new Error("redirected to a disallowed URL");
        current = next;
        continue;
      }
      const contentType = headers["content-type"] ?? "";
      if (statusCode !== 200) throw new Error(`page responded with ${statusCode}`);
      if (!/^(text\/html|application\/xhtml\+xml)\s*(;|$)/i.test(contentType)) {
        throw new Error("response is not HTML");
      }
      const body = await readBody({ response });
      return { html: decodeHtml({ body, contentType }), url: current };
    } finally {
      response.destroy();
    }
  }
  throw new Error("redirected too many times");
}
