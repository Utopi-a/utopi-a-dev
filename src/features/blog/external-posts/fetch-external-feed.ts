import type { ExternalFeed } from "@/features/blog/external-posts/external-feeds";
import { parseExternalFeed } from "@/features/blog/external-posts/parse-external-feed";

const TIMEOUT_MS = 5_000;
const MAX_BYTES = 1_000_000;
const MAX_REDIRECTS = 3;

async function readText({ response }: { response: Response }): Promise<string> {
  if (!response.body) throw new Error("feed has no body");
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    bytes += chunk.byteLength;
    if (bytes > MAX_BYTES) throw new Error("feed is too large");
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

export async function fetchExternalFeed({ feed }: { feed: ExternalFeed }) {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = new URL(feed.feedUrl);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const response = await fetch(url, { signal, redirect: "manual", cache: "no-store" });
    if (response.status >= 300 && response.status < 400) {
      const next = new URL(response.headers.get("location") ?? "", url);
      if (next.origin !== url.origin) throw new Error("feed redirected to another host");
      url = next;
      continue;
    }
    if (!response.ok) throw new Error(`feed responded with ${response.status}`);
    return parseExternalFeed({ xml: await readText({ response }), feed });
  }
  throw new Error("feed redirected too many times");
}
