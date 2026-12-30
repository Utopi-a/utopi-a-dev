import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeProvider } from "next-themes";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { renderMediaEmbed } from "@/features/blog/embeds/media";

const tweetUrl = "https://x.com/jack/status/20";
const instagramUrl = "https://www.instagram.com/p/CuE2WNQs6vH/";
const videoUrl = "https://www.youtube.com/watch?v=tPEE9ZwTmy0";

function renderToPage({ href, preview = false }: { href: string; preview?: boolean }) {
  const page = document.createElement("div");
  page.innerHTML = renderToStaticMarkup(renderMediaEmbed({ href, preview }));
  return page;
}

function renderInBrowser({ href, preview = false }: { href: string; preview?: boolean }) {
  return render(renderMediaEmbed({ href, preview }));
}

afterEach(() => vi.unstubAllGlobals());

const youtube = "https://www.youtube-nocookie.com/embed";

describe("サーバーで描画した公開ページ", () => {
  test.each([
    [videoUrl, `${youtube}/tPEE9ZwTmy0`, "YouTube の動画"],
    ["https://m.youtube.com/watch?app=desktop&v=tPEE9ZwTmy0", `${youtube}/tPEE9ZwTmy0`],
    ["https://music.youtube.com/watch?v=tPEE9ZwTmy0&si=abc", `${youtube}/tPEE9ZwTmy0`],
    ["https://www.youtube.com/shorts/tPEE9ZwTmy0?feature=share", `${youtube}/tPEE9ZwTmy0`],
    ["https://www.youtube.com/live/tPEE9ZwTmy0", `${youtube}/tPEE9ZwTmy0`],
    ["https://youtu.be/tPEE9ZwTmy0?si=abc&t=90", `${youtube}/tPEE9ZwTmy0?start=90`],
    [`${videoUrl}&t=1h2m3s`, `${youtube}/tPEE9ZwTmy0?start=3723`],
    [`${videoUrl}&t=45s`, `${youtube}/tPEE9ZwTmy0?start=45`],
    [`${videoUrl}&t=soon`, `${youtube}/tPEE9ZwTmy0`],
    [
      `${videoUrl}&list=PLBCF2DAC6FFB574DE&index=2`,
      `${youtube}/tPEE9ZwTmy0?list=PLBCF2DAC6FFB574DE`,
    ],
    [`${videoUrl}&list=RDtPEE9ZwTmy0`, `${youtube}/tPEE9ZwTmy0`],
    [
      "https://www.youtube.com/playlist?list=PLBCF2DAC6FFB574DE",
      `${youtube}/videoseries?list=PLBCF2DAC6FFB574DE`,
      "YouTube の再生リスト",
    ],
    [
      "https://open.spotify.com/intl-ja/track/11dFghVXANMlKmJXsNCbNl?si=abc",
      "https://open.spotify.com/embed/track/11dFghVXANMlKmJXsNCbNl",
      "Spotify の曲",
    ],
    [
      "https://open.spotify.com/episode/7makk4oTQel546B0PZlDM5",
      "https://open.spotify.com/embed/episode/7makk4oTQel546B0PZlDM5",
      "Spotify のエピソード",
    ],
    [
      "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
      "https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M",
      "Spotify のプレイリスト",
    ],
    [
      "https://music.apple.com/jp/album/in-between-dreams/1440857781",
      "https://embed.music.apple.com/jp/album/in-between-dreams/1440857781",
      "Apple Music のアルバム",
    ],
    [
      "https://music.apple.com/jp/album/夜/1440857781?i=1440857915&uo=4",
      "https://embed.music.apple.com/jp/album/%E5%A4%9C/1440857781?i=1440857915",
      "Apple Music の曲",
    ],
    [
      "https://music.apple.com/jp/song/better-together/1440857915",
      "https://embed.music.apple.com/jp/song/better-together/1440857915",
      "Apple Music の曲",
    ],
    [
      "https://music.apple.com/us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb",
      "https://embed.music.apple.com/us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb",
      "Apple Music のプレイリスト",
    ],
    [
      "https://podcasts.apple.com/us/podcast/the-daily/id1200361736",
      "https://embed.podcasts.apple.com/us/podcast/the-daily/id1200361736",
      "Apple Podcasts の番組",
    ],
    [
      "https://podcasts.apple.com/us/podcast/the-daily/id1200361736?i=1000700000000",
      "https://embed.podcasts.apple.com/us/podcast/the-daily/id1200361736?i=1000700000000",
      "Apple Podcasts のエピソード",
    ],
    [
      "https://m.soundcloud.com/forss/flickermood?utm_source=clipboard",
      "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fforss%2Fflickermood&auto_play=false",
      "SoundCloud の曲",
    ],
    [
      "https://soundcloud.com/forss/sets/soulhack",
      "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fforss%2Fsets%2Fsoulhack&auto_play=false",
      "SoundCloud のプレイリスト",
    ],
    [
      "https://www.mixcloud.com/spartacus/party-time/",
      "https://player-widget.mixcloud.com/widget/iframe/?feed=https%3A%2F%2Fwww.mixcloud.com%2Fspartacus%2Fparty-time%2F&hide_cover=1",
      "Mixcloud の番組",
    ],
    ["https://vimeo.com/76979871", "https://player.vimeo.com/video/76979871?dnt=1", "Vimeo の動画"],
    [
      "https://vimeo.com/channels/staffpicks/76979871#t=1m2s",
      "https://player.vimeo.com/video/76979871?dnt=1#t=62s",
    ],
    [
      "https://vimeo.com/76979871/8272103f6e",
      "https://player.vimeo.com/video/76979871?h=8272103f6e&dnt=1",
    ],
    [
      "https://player.vimeo.com/video/76979871?h=8272103f6e&autoplay=1",
      "https://player.vimeo.com/video/76979871?h=8272103f6e&dnt=1",
    ],
    [
      "https://www.nicovideo.jp/watch/sm9?from=30",
      "https://embed.nicovideo.jp/watch/sm9?from=30",
      "ニコニコ動画の動画",
    ],
    ["https://sp.nicovideo.jp/watch/so38016254", "https://embed.nicovideo.jp/watch/so38016254"],
    ["https://nico.ms/sm9?ref=share", "https://embed.nicovideo.jp/watch/sm9"],
    [
      "https://www.tiktok.com/@scout2015/video/6718335390845095173?lang=ja",
      "https://www.tiktok.com/player/v1/6718335390845095173?music_info=1&description=1",
      "TikTok の投稿",
    ],
  ])("%s を公式の埋め込みにする", (href, src, title?: string) => {
    const page = renderToPage({ href });
    const frame = page.querySelector("iframe");
    expect(frame?.getAttribute("src")).toBe(src);
    if (title) expect(frame?.title).toBe(title);
    expect(page.querySelector("a")?.getAttribute("href")).toBe(href);
  });

  test("自動再生を許さず、近づくまで読み込まず、親ページを動かせない iframe にする", () => {
    const frame = renderToPage({ href: videoUrl }).querySelector("iframe");
    expect(frame?.getAttribute("loading")).toBe("lazy");
    expect(frame?.getAttribute("allow")).not.toContain("autoplay");
    expect(frame?.getAttribute("sandbox")).not.toContain("allow-top-navigation");
    expect(frame?.getAttribute("referrerpolicy")).toBe("strict-origin-when-cross-origin");
  });

  test("埋め込みが表示されなくても、元のページを新しいタブで開ける", () => {
    const link = renderToPage({ href: tweetUrl }).querySelector("a");
    expect(link?.textContent).toBe("X で開く");
    expect(link?.getAttribute("href")).toBe(tweetUrl);
    expect(link?.getAttribute("rel")).toBe("noopener");
  });

  test("外部の script を親ページに入れない", () => {
    for (const href of [tweetUrl, instagramUrl, videoUrl]) {
      expect(renderToPage({ href }).querySelector("script")).toBeNull();
    }
  });
});

describe("埋め込みにしない URL", () => {
  test.each([
    // 接続先の偽装
    "http://www.youtube.com/watch?v=tPEE9ZwTmy0",
    "javascript:alert(1)//youtube.com/watch?v=tPEE9ZwTmy0",
    "//www.youtube.com/watch?v=tPEE9ZwTmy0",
    "https://user:pass@www.youtube.com/watch?v=tPEE9ZwTmy0",
    "https://www.youtube.com@example.com/watch?v=tPEE9ZwTmy0",
    "https://www.youtube.com:8443/watch?v=tPEE9ZwTmy0",
    "https://www.youtube.com.example.com/watch?v=tPEE9ZwTmy0",
    "https://notyoutube.com/watch?v=tPEE9ZwTmy0",
    "https://example.com/?u=https://youtu.be/tPEE9ZwTmy0",
    "watch?v=tPEE9ZwTmy0",
    "",
    // ID の形が違う
    "https://www.youtube.com/watch?v=short",
    'https://www.youtube.com/watch?v=tPEE9ZwTmy0"onload="x',
    "https://youtu.be/tPEE9ZwTmy0/../../redirect",
    "https://www.youtube.com/playlist?list=WL",
    "https://x.com/jack/status/20abc",
    "https://x.com/jack/status/020",
    "https://open.spotify.com/track/tooshort",
    "https://vimeo.com/76979871/not-a-key",
    "https://www.nicovideo.jp/watch/sm9/../../user",
    "https://www.tiktok.com/@scout2015/video/%2e%2e%2f1",
    "https://music.apple.com/jp/album/%2e%2e/%2e%2e/x",
    // 作品や投稿ではないページ
    "https://www.youtube.com/@hiddentracktv2",
    "https://x.com/jack",
    "https://open.spotify.com/user/spotify",
    "https://music.apple.com/jp/artist/x/159260351",
    "https://soundcloud.com/forss",
    "https://soundcloud.com/forss/tracks",
    "https://soundcloud.com/discover/sets",
    "https://vimeo.com/staff",
    "https://www.nicovideo.jp/user/1",
    "https://www.tiktok.com/@scout2015",
    "https://www.instagram.com/instagram/",
    "https://www.mixcloud.com/spartacus/uploads/",
    // 転送先を調べないと ID がわからない短縮 URL
    "https://vm.tiktok.com/ZMabcdefg/",
    "https://on.soundcloud.com/abcdefg",
    "https://t.co/abcdefg",
  ])("%s は null を返す", (href) => {
    expect(renderMediaEmbed({ href, preview: false })).toBeNull();
    expect(renderMediaEmbed({ href, preview: true })).toBeNull();
  });
});

describe("X と Instagram の投稿", () => {
  const tweetSrc = "https://platform.twitter.com/embed/Tweet.html?id=20&lang=ja&dnt=true";
  const postSrc = "https://www.instagram.com/p/CuE2WNQs6vH/embed/captioned/";

  test.each([
    [tweetUrl, `${tweetSrc}&theme=light`, "X のポスト"],
    ["https://mobile.twitter.com/jack/status/20?s=20", `${tweetSrc}&theme=light`, "X のポスト"],
    ["https://twitter.com/jack/status/20/photo/1", `${tweetSrc}&theme=light`, "X のポスト"],
    ["https://x.com/i/web/status/20", `${tweetSrc}&theme=light`, "X のポスト"],
    [instagramUrl, postSrc, "Instagram の投稿"],
    ["https://www.instagram.com/meta/p/CuE2WNQs6vH/?img_index=1", postSrc, "Instagram の投稿"],
    [
      "https://www.instagram.com/reels/CuE2WNQs6vH/",
      "https://www.instagram.com/reel/CuE2WNQs6vH/embed/captioned/",
      "Instagram の投稿",
    ],
  ])("%s を公式の埋め込みにする", (href, src, title) => {
    renderInBrowser({ href });
    expect(screen.getByTitle(title)).toHaveAttribute("src", src);
  });

  test("ダークテーマでは X のポストも暗くする", () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addListener: () => {},
      removeListener: () => {},
    }));
    render(
      <ThemeProvider defaultTheme="dark" enableSystem={false}>
        {renderMediaEmbed({ href: tweetUrl, preview: false })}
      </ThemeProvider>,
    );
    expect(screen.getByTitle("X のポスト")).toHaveAttribute("src", `${tweetSrc}&theme=dark`);
  });

  function report({
    frame,
    origin,
    data,
  }: {
    frame: Window | null;
    origin: string;
    data: unknown;
  }) {
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { source: frame, origin, data }));
    });
  }
  const resizeTweet = (height: unknown) => ({
    "twttr.embed": {
      jsonrpc: "2.0",
      method: "twttr.private.resize",
      params: [{ width: 550, height }],
    },
  });
  const xOrigin = "https://platform.twitter.com";

  test("知らされた高さに合わせる", () => {
    renderInBrowser({ href: tweetUrl });
    renderInBrowser({ href: instagramUrl });
    const tweet = screen.getByTitle<HTMLIFrameElement>("X のポスト");
    const post = screen.getByTitle<HTMLIFrameElement>("Instagram の投稿");
    report({ frame: tweet.contentWindow, origin: xOrigin, data: resizeTweet(273.2) });
    report({
      frame: post.contentWindow,
      origin: "https://www.instagram.com",
      data: JSON.stringify({ type: "MEASURE", details: { height: 812 } }),
    });
    expect(tweet.style.height).toBe("274px");
    expect(post.style.height).toBe("812px");
  });

  test("別の送信元、別のフレーム、形の違う通知では高さを変えない", () => {
    renderInBrowser({ href: tweetUrl });
    const tweet = screen.getByTitle<HTMLIFrameElement>("X のポスト");
    const frame = tweet.contentWindow;
    report({ frame, origin: "https://example.com", data: resizeTweet(100) });
    report({ frame, origin: `${xOrigin}.example.com`, data: resizeTweet(100) });
    report({ frame: window, origin: xOrigin, data: resizeTweet(100) });
    for (const data of [null, "text", {}, { "twttr.embed": null }, resizeTweet("100px")]) {
      report({ frame, origin: xOrigin, data });
    }
    for (const height of [0, -1, Number.NaN]) {
      report({ frame, origin: xOrigin, data: resizeTweet(height) });
    }
    expect(tweet.style.height).toBe("");

    report({ frame, origin: xOrigin, data: resizeTweet(9_999_999) });
    expect(tweet.style.height).toBe("3000px");
  });
});

describe("下書きのプレビュー", () => {
  test.each([
    videoUrl,
    tweetUrl,
    instagramUrl,
    "https://soundcloud.com/forss/flickermood",
  ])("%s を開いただけでは外部に接続しない", (href) => {
    const page = renderToPage({ href, preview: true });
    expect(page.querySelector("iframe, img, script, link")).toBeNull();
    const { container } = renderInBrowser({ href, preview: true });
    expect(container.querySelector("iframe, img, script, link")).toBeNull();
    expect(screen.getByRole("link")).toHaveAttribute("href", href);
  });

  test("ボタンを押すと読み込む", async () => {
    renderInBrowser({ href: videoUrl, preview: true });
    await userEvent.click(screen.getByRole("button", { name: "YouTube の動画を表示" }));
    expect(screen.getByTitle("YouTube の動画")).toHaveAttribute("src", `${youtube}/tPEE9ZwTmy0`);
  });

  test("URL を書き換えたら、もう一度押すまで読み込まない", async () => {
    const { container, rerender } = renderInBrowser({ href: videoUrl, preview: true });
    await userEvent.click(screen.getByRole("button"));
    rerender(renderMediaEmbed({ href: "https://youtu.be/jfKfPfyJRdk", preview: true }));
    expect(container.querySelector("iframe")).toBeNull();
    expect(screen.getByRole("button", { name: "YouTube の動画を表示" })).toBeVisible();
  });
});

test("資料やコードのカードも同じ埋め込み枠から元のページを開ける", () => {
  const href = "https://codepen.io/example/pen/abcDEF?utm_source=feed";
  const page = renderToPage({ href });
  expect(page.querySelector("iframe")?.src).toBe(
    "https://codepen.io/example/embed/abcDEF?default-tab=result",
  );
  expect(page.querySelector("a")?.href).toBe(href);
});
