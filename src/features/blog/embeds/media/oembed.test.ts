import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getOEmbed, supportsOEmbed } from "./oembed";

// 応答の html は、2026-12-30 に各公式エンドポイントが返した値から必要な部分を写したもの
const SPEAKER_DECK_HTML =
  '<iframe title="CSS Performance Tooling" id="talk_frame_118579" class="speakerdeck-iframe" src="https://speakerdeck.com/player/8dfcb6101d210132ff4412198c64cd5d" width="710" height="399" allowfullscreen="allowfullscreen"></iframe>\n';
const SLIDESHARE_HTML =
  '<iframe src="https://www.slideshare.net/slideshow/embed_code/key/6PCWPGFw9SwsAY" width="427" height="356" allowfullscreen> </iframe> <div> <a href="https://www.slideshare.net/haraldf">Harald Felgner, PhD</a> </div>\n';
const BLUESKY_HTML =
  '<blockquote class="bluesky-embed" data-bluesky-uri="at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3l6oveex3ii2l" data-bluesky-cid="bafy"><p lang="en">Hello</p></blockquote><script async src="https://embed.bsky.app/static/embed.js"></script>';

const SPEAKER_DECK = "https://speakerdeck.com/addyosmani/css-performance-tooling";
const SLIDESHARE = "https://www.slideshare.net/haraldf/business-quotes-for-2011";
const BLUESKY = "https://bsky.app/profile/bsky.app/post/3l6oveex3ii2l";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function respondWithHtml(html: string) {
  fetchMock.mockResolvedValue(Response.json({ type: "rich", version: "1.0", html }));
}

function resolve(href: string) {
  return getOEmbed({ href, signal: new AbortController().signal });
}

describe("getOEmbed", () => {
  it.each([
    {
      href: `${SPEAKER_DECK}/?slide=5&token=secret#x`,
      html: SPEAKER_DECK_HTML,
      endpoint: "https://speakerdeck.com/oembed.json",
      sentUrl: SPEAKER_DECK,
      src: "https://speakerdeck.com/player/8dfcb6101d210132ff4412198c64cd5d?slide=5",
    },
    {
      href: "https://de.slideshare.net/haraldf/business-quotes-for-2011?token=secret",
      html: SLIDESHARE_HTML,
      endpoint: "https://www.slideshare.net/api/oembed/2",
      sentUrl: SLIDESHARE,
      src: "https://www.slideshare.net/slideshow/embed_code/key/6PCWPGFw9SwsAY",
    },
    {
      href: "https://bsky.app/profile/BSKY.app/post/3l6oveex3ii2l?token=secret",
      html: BLUESKY_HTML,
      endpoint: "https://embed.bsky.app/oembed",
      sentUrl: BLUESKY,
      src: "https://embed.bsky.app/embed/did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.post/3l6oveex3ii2l",
    },
  ])("$endpoint に query を除いた URL を問い合わせる", async ({
    href,
    html,
    endpoint,
    sentUrl,
    src,
  }) => {
    respondWithHtml(html);

    expect(supportsOEmbed(href)).toBe(true);
    expect(await resolve(href)).toMatchObject({ src });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [requested, init] = fetchMock.mock.calls[0];
    const url = new URL(String(requested));
    expect(url.origin + url.pathname).toBe(endpoint);
    expect(Object.fromEntries(url.searchParams)).toEqual({ url: sentUrl, format: "json" });
    expect(init?.redirect).toBe("error");
  });

  it("Speaker Deck のページ番号が不正なら、先頭から表示する", async () => {
    respondWithHtml(SPEAKER_DECK_HTML);

    expect(await resolve(`${SPEAKER_DECK}?slide=2%26x`)).toMatchObject({
      src: "https://speakerdeck.com/player/8dfcb6101d210132ff4412198c64cd5d",
    });
  });

  it("番号の付いた SlideShare の URL は、通信せずに埋め込む", async () => {
    const href = "https://www.slideshare.net/slideshow/business-quotes-for-2011/6435157?from=x";

    expect(supportsOEmbed(href)).toBe(true);
    expect(await resolve(href)).toMatchObject({
      src: "https://www.slideshare.net/slideshow/embed_code/6435157",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    "not a url",
    "http://speakerdeck.com/holman/git-and-github-secrets",
    "https://speakerdeck.com:8443/holman/git-and-github-secrets",
    "https://user:pass@speakerdeck.com/holman/git-and-github-secrets",
    "https://speakerdeck.com.example.com/holman/git-and-github-secrets",
    "https://speakerdeck.com/holman",
    "https://speakerdeck.com/player/4fbb466115a68f0022014f77",
    "https://www.slideshare.net/slideshow/title/6435157/2",
    "https://www.slideshare.net/slideshow/title/0x1",
    "https://evil.slideshare.net/slideshow/title/6435157",
    "https://www.slideshare.net/explore/business",
    "https://bsky.app/profile/bsky.app",
    "https://bsky.app/profile/nodots/post/3l6oveex3ii2l",
    "https://bsky.app/profile/bsky.app/post/short",
    "https://example.com/holman/git-and-github-secrets",
  ])("対応しない %s は通信しない", async (href) => {
    expect(supportsOEmbed(href)).toBe(false);
    expect(await resolve(href)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    { name: "別のホスト", href: SPEAKER_DECK, from: "speakerdeck.com", to: "evil.example" },
    { name: "別のパス", href: SPEAKER_DECK, from: "/player/", to: "/other/" },
    { name: "ID の後の query", href: SPEAKER_DECK, from: 'cd5d"', to: 'cd5d?next=x"' },
    { name: "別のホスト", href: SLIDESHARE, from: "www.slideshare.net", to: "evil.example" },
    { name: "不正な key", href: SLIDESHARE, from: "6PCWPGFw9SwsAY", to: "../../logout" },
    { name: "別の投稿", href: BLUESKY, from: "3l6oveex3ii2l", to: "3l6oveex3ii2m" },
    { name: "不正な DID", href: BLUESKY, from: "did:plc:z72i", to: "did:web:z72i" },
    { name: "先頭の別の要素", href: BLUESKY, from: "<blockquote", to: "<img><blockquote" },
  ])("$href の応答が$nameなら埋め込まない", async ({ href, from, to }) => {
    const html = { [SPEAKER_DECK]: SPEAKER_DECK_HTML, [SLIDESHARE]: SLIDESHARE_HTML }[href];
    respondWithHtml((html ?? BLUESKY_HTML).replace(from, to));

    expect(await resolve(href)).toBeNull();
  });

  it("公開されていないページは null にする", async () => {
    fetchMock.mockResolvedValue(new Response("post not found", { status: 404 }));

    expect(await resolve(BLUESKY)).toBeNull();
  });

  it.each([
    { name: "混雑", response: () => new Response("", { status: 429 }) },
    { name: "障害", response: () => new Response("", { status: 503 }) },
    { name: "JSON でない応答", response: () => new Response("<html></html>") },
    { name: "html の無い応答", response: () => Response.json({ type: "rich" }) },
  ])("$nameは例外にする", async ({ response }) => {
    fetchMock.mockResolvedValue(response());

    await expect(resolve(SPEAKER_DECK)).rejects.toThrow();
  });

  it("大きすぎる応答は、最後まで読まずに打ち切る", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({
      pull: (controller) => controller.enqueue(new Uint8Array(40_000).fill(0x20)),
      cancel,
    });
    fetchMock.mockResolvedValue(new Response(body));

    await expect(resolve(SPEAKER_DECK)).rejects.toThrow("too large");
    expect(cancel).toHaveBeenCalled();
  });

  it("期限が来たら問い合わせを中断する", async () => {
    fetchMock.mockImplementation(async (_url, init) => {
      init?.signal?.throwIfAborted();
      return Response.json({ html: SPEAKER_DECK_HTML });
    });

    await expect(
      getOEmbed({ href: SPEAKER_DECK, signal: AbortSignal.abort(new Error("timeout")) }),
    ).rejects.toThrow("timeout");
  });
});
