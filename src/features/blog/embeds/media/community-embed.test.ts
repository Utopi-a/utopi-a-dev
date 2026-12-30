import { afterEach, describe, expect, it, vi } from "vitest";
import { findCommunityEmbed } from "./community-embed";

const LOOM_ID = "e883f70b219a49f6ba7fbeac71a72604";
const TWITCH_END = "autoplay=false&parent=www.utopi-a.dev&parent=localhost";

function findSrc(href: string) {
  return findCommunityEmbed(new URL(href))?.src;
}

afterEach(() => vi.unstubAllEnvs());

describe("findCommunityEmbed", () => {
  it.each([
    [
      "Twitch の配信",
      "https://www.twitch.tv/twitch?tt_medium=share",
      `https://player.twitch.tv/?channel=twitch&${TWITCH_END}`,
    ],
    [
      "Twitch の動画",
      "https://www.twitch.tv/videos/40464143?t=1h2m3s&filter=all",
      `https://player.twitch.tv/?video=v40464143&time=1h2m3s&${TWITCH_END}`,
    ],
    [
      "Twitch のコレクション",
      "https://www.twitch.tv/collections/DHetedhyqBSVMg",
      `https://player.twitch.tv/?collection=DHetedhyqBSVMg&${TWITCH_END}`,
    ],
    [
      "Twitch のクリップ",
      "https://m.twitch.tv/twitch/clip/IncredulousAbstemiousFennelImGlitch?featured=false",
      `https://clips.twitch.tv/embed?clip=IncredulousAbstemiousFennelImGlitch&${TWITCH_END}`,
    ],
    [
      "Twitch のクリップ",
      "https://clips.twitch.tv/Awkward-Helpless_Salamander",
      `https://clips.twitch.tv/embed?clip=Awkward-Helpless_Salamander&${TWITCH_END}`,
    ],
    ["Kick の配信", "https://kick.com/xqc?ref=share", "https://player.kick.com/xqc"],
    [
      "ツイキャスの配信",
      "https://twitcasting.tv/twitcasting_jp",
      "https://twitcasting.tv/twitcasting_jp/embeddedplayer/live",
    ],
    [
      "ツイキャスの配信",
      "https://twitcasting.tv/c%3Autopia",
      "https://twitcasting.tv/c:utopia/embeddedplayer/live",
    ],
    [
      "ニコニコ生放送の番組",
      "https://live.nicovideo.jp/watch/lv345000000?ref=share",
      "https://live.nicovideo.jp/embed/lv345000000",
    ],
    [
      "bilibili の動画",
      "https://www.bilibili.com/video/BV1B7411m7LV/?spm_id_from=333&vd_source=secret&p=2&t=90",
      "https://player.bilibili.com/player.html?bvid=BV1B7411m7LV&autoplay=0&p=2&t=90",
    ],
    [
      "bilibili の動画",
      "https://m.bilibili.com/video/av170001",
      "https://player.bilibili.com/player.html?aid=170001&autoplay=0",
    ],
    [
      "Dailymotion の動画",
      "https://geo.dailymotion.com/player/x8lr5.html?video=x84sh87&mute=true",
      "https://geo.dailymotion.com/player/x8lr5.html?video=x84sh87",
    ],
    [
      "Streamable の動画",
      "https://streamable.com/5rneah",
      "https://streamable.com/e/5rneah?autoplay=0",
    ],
    [
      "Loom の動画",
      `https://www.loom.com/share/${LOOM_ID}?sid=secret&t=80`,
      `https://www.loom.com/embed/${LOOM_ID}?t=80s`,
    ],
    [
      "Loom の動画",
      `https://www.loom.com/share/How-to-use-Loom-${LOOM_ID}`,
      `https://www.loom.com/embed/${LOOM_ID}`,
    ],
    [
      "TED の講演",
      "https://www.ted.com/talks/sir_ken_robinson_do_schools_kill_creativity?language=ja&utm_source=x",
      "https://embed.ted.com/talks/sir_ken_robinson_do_schools_kill_creativity?language=ja",
    ],
    [
      "Internet Archive の資料",
      "https://archive.org/embed/BigBuckBunny_124?autoplay=1",
      "https://archive.org/embed/BigBuckBunny_124",
    ],
    [
      "Pinterest のピン",
      "https://jp.pinterest.com/pin/99360735500167749/",
      "https://assets.pinterest.com/ext/embed.html?id=99360735500167749",
    ],
    [
      "Pinterest のピン",
      "https://www.pinterest.com/pin/next-stop-pinterest--99360735500167749/",
      "https://assets.pinterest.com/ext/embed.html?id=99360735500167749",
    ],
    [
      "Misskey のノート",
      "https://misskey.design/notes/avdbe6iiztm02jr7",
      "https://misskey.design/embed/notes/avdbe6iiztm02jr7",
    ],
    [
      "LinkedIn の投稿",
      "https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A6898694772484112384/",
      "https://www.linkedin.com/embed/feed/update/urn:li:share:6898694772484112384",
    ],
    [
      "LinkedIn の投稿",
      "https://www.linkedin.com/posts/someone_a-share-of-news-activity-6898694772484112384-AbC_?utm_source=share",
      "https://www.linkedin.com/embed/feed/update/urn:li:activity:6898694772484112384",
    ],
    ["Telegram の投稿", "https://t.me/s/telegram/83", "https://t.me/telegram/83?embed=1"],
    [
      "GIPHY の GIF",
      "https://giphy.com/gifs/confused-clark-kent-YsTs5ltWtEhnq",
      "https://giphy.com/embed/YsTs5ltWtEhnq",
    ],
  ])("%s: %s", (title, href, src) => {
    expect(findCommunityEmbed(new URL(href))).toMatchObject({ title, src });
  });

  it("本番の Twitch には公開ドメインだけを表示元として渡す", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(
      new URL(findSrc("https://www.twitch.tv/twitch") ?? "").searchParams.getAll("parent"),
    ).toEqual(["www.utopi-a.dev"]);
  });

  it.each([
    ["Twitch の一覧ページ", "https://www.twitch.tv/directory"],
    ["Twitch の配信者の動画一覧", "https://www.twitch.tv/twitch/videos"],
    ["Kick の一覧ページ", "https://kick.com/browse"],
    ["Kick の録画", "https://kick.com/xqc/videos/5b2f6a0c-0000-4000-8000-000000000000"],
    ["ツイキャスの録画", "https://twitcasting.tv/twitcasting_jp/movie/832325081"],
    ["ツイキャスの検索", "https://twitcasting.tv/search"],
    ["プレーヤー ID のない Dailymotion", "https://www.dailymotion.com/video/x84sh87"],
    ["動画 ID のない Dailymotion", "https://geo.dailymotion.com/player/x8lr5.html"],
    ["bilibili の短縮 URL", "https://b23.tv/AbCdEf"],
    ["Streamable の案内ページ", "https://streamable.com/pricing"],
    ["TED の一覧ページ", "https://www.ted.com/talks/browse"],
    ["Internet Archive のコレクションかもしれない URL", "https://archive.org/details/prelinger"],
    ["Pinterest の短縮 URL", "https://pin.it/AbCdEf"],
    ["Pinterest のボード", "https://www.pinterest.com/kentbrew/art/"],
    ["埋め込みに対応していない Misskey サーバー", "https://misskey.io/notes/avdakc4dmzrq2x7a"],
    ["LinkedIn の記事", "https://www.linkedin.com/pulse/some-article-someone/"],
    ["Telegram の非公開チャンネル", "https://t.me/c/1234567890/83"],
    ["GIPHY の検索", "https://giphy.com/search/cat"],
    ["よく似た別ドメイン", "https://www.twitch.tv.example.com/twitch"],
    ["許可していないサブドメイン", "https://evil.streamable.com/5rneah"],
  ])("%s は埋め込まない", (_, href) => {
    expect(findCommunityEmbed(new URL(href))).toBeNull();
  });

  it.each([
    ["https://www.twitch.tv/videos/40464143?t=1h%26parent%3Devil.example", "parent=evil.example"],
    ["https://www.bilibili.com/video/BV1B7411m7LV?p=0&t=1%26autoplay%3D1", "t="],
    ["https://www.ted.com/talks/a_b?language=ja%26x%3D1", "language"],
  ])("形式に合わない追加の値は渡さない: %s", (href, dropped) => {
    const src = findSrc(href);
    expect(src).toMatch(/^https:/);
    expect(decodeURIComponent(src ?? "")).not.toContain(dropped);
  });
});
