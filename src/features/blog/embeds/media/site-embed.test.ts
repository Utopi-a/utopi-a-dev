import { describe, expect, it } from "vitest";
import { findSiteEmbed } from "./site-embed";

const PUBLISHED =
  "2PACX-1vQNx0ZoQeabN7TRNtptkyIRQXIylnPTlWsjVRtYZ8pM2WpgpRBCwtzFZdMWH7_kmMXSxu7gdyJs_SZQ";
const FORM = "1FAIpQLSdxyz_0123456789-abcdefg";
const DID = "did:plc:z72i7hdynmk6r22z27h6tvur";

describe("findSiteEmbed", () => {
  it.each([
    [
      "Google スライド",
      `https://docs.google.com/presentation/d/e/${PUBLISHED}/pub?start=true&loop=true&delayms=3000`,
      `https://docs.google.com/presentation/d/e/${PUBLISHED}/embed?start=false&loop=false`,
    ],
    [
      "Google ドキュメント",
      `https://docs.google.com/document/d/e/${PUBLISHED}/pub`,
      `https://docs.google.com/document/d/e/${PUBLISHED}/pub?embedded=true`,
    ],
    [
      "Google スプレッドシート",
      `https://docs.google.com/spreadsheets/d/e/${PUBLISHED}/pubhtml`,
      `https://docs.google.com/spreadsheets/d/e/${PUBLISHED}/pubhtml?widget=true&headers=false`,
    ],
    [
      "Google スプレッドシート",
      `https://docs.google.com/spreadsheets/d/e/${PUBLISHED}/pubhtml?gid=1217359585&single=true`,
      `https://docs.google.com/spreadsheets/d/e/${PUBLISHED}/pubhtml?gid=1217359585&single=true&widget=true&headers=false`,
    ],
    [
      "Google フォーム",
      `https://docs.google.com/forms/d/e/${FORM}/viewform?usp=sf_link`,
      `https://docs.google.com/forms/d/e/${FORM}/viewform?embedded=true`,
    ],
    [
      "Google マップ",
      "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3240.8!2d139.7!3d35.68!2m3!1f0!2f0!3f0!2z5p2x5Lqs6aeF!5e0!3m2!1sja!2sjp&utm_source=x",
      "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3240.8!2d139.7!3d35.68!2m3!1f0!2f0!3f0!2z5p2x5Lqs6aeF!5e0!3m2!1sja!2sjp",
    ],
    [
      "Google マイマップ",
      "https://www.google.com/maps/d/u/0/viewer?mid=1AbC_d-9&usp=sharing",
      "https://www.google.com/maps/d/embed?mid=1AbC_d-9",
    ],
    [
      "Figma",
      "https://www.figma.com/design/nrPSsILSYjesyc5UHjYYa4/%E7%94%BB%E9%9D%A2?node-id=12-34&t=secret-1",
      "https://embed.figma.com/design/nrPSsILSYjesyc5UHjYYa4?embed-host=utopi-a&node-id=12-34",
    ],
    [
      "Figma",
      "https://www.figma.com/file/nrPSsILSYjesyc5UHjYYa4/Name?node-id=0%3A1",
      "https://embed.figma.com/design/nrPSsILSYjesyc5UHjYYa4?embed-host=utopi-a&node-id=0-1",
    ],
    [
      "CodePen",
      "https://codepen.io/chriscoyier/pen/gfdDu?editors=1100",
      "https://codepen.io/chriscoyier/embed/gfdDu?default-tab=result",
    ],
    [
      "CodePen",
      "https://codepen.io/team/codepen/pen/PNaGbb",
      "https://codepen.io/team/codepen/embed/PNaGbb?default-tab=result",
    ],
    [
      "CodeSandbox",
      "https://codesandbox.io/s/my-app-7giodp?utm_source=x",
      "https://codesandbox.io/embed/my-app-7giodp",
    ],
    [
      "CodeSandbox",
      "https://codesandbox.io/p/sandbox/react-new?file=/src/index.js",
      "https://codesandbox.io/p/sandbox/react-new",
    ],
    [
      "StackBlitz",
      "https://stackblitz.com/edit/angular?file=src%2Fmain.ts",
      "https://stackblitz.com/edit/angular?embed=1",
    ],
    [
      "Scratch",
      "https://scratch.mit.edu/projects/10128407/",
      "https://scratch.mit.edu/projects/10128407/embed",
    ],
    [
      "Speaker Deck",
      "https://speakerdeck.com/player/4fbb466115a68f0022014f77?slide=2",
      "https://speakerdeck.com/player/4fbb466115a68f0022014f77",
    ],
    [
      "SlideShare",
      "https://www.slideshare.net/slideshow/embed_code/key/8E6ZqYJVwYGhVx?startSlide=1",
      "https://www.slideshare.net/slideshow/embed_code/key/8E6ZqYJVwYGhVx",
    ],
    [
      "ドクセル",
      "https://www.docswell.com/s/ku-suke/LK7J5V-hello-docswell#p3",
      "https://www.docswell.com/slide/LK7J5V/embed",
    ],
    [
      "note",
      "https://note.com/ruindig/n/n523d7ec4d403?sub_rt=share_b",
      "https://note.com/embed/notes/n523d7ec4d403",
    ],
    [
      "Reddit",
      "https://www.reddit.com/r/reactjs/comments/1h5vbqk/react_19_is_now_stable/?utm_source=share",
      "https://embed.reddit.com/r/reactjs/comments/1h5vbqk/",
    ],
    [
      "Facebook",
      "https://m.facebook.com/20531316728/posts/10154009990506729/?__tn__=R",
      "https://www.facebook.com/plugins/post.php?href=https%3A%2F%2Fwww.facebook.com%2F20531316728%2Fposts%2F10154009990506729&show_text=true",
    ],
    [
      "Facebook",
      "https://www.facebook.com/permalink.php?story_fbid=pfbid02abcXYZ&id=100064&fbclid=x",
      "https://www.facebook.com/plugins/post.php?href=https%3A%2F%2Fwww.facebook.com%2Fpermalink.php%3Fstory_fbid%3Dpfbid02abcXYZ%26id%3D100064&show_text=true",
    ],
    [
      "Facebook",
      "https://www.facebook.com/FacebookDevelopers/videos/10152454700553553/",
      "https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2FFacebookDevelopers%2Fvideos%2F10152454700553553%2F&show_text=false",
    ],
    [
      "Facebook",
      "https://www.facebook.com/watch/?v=10152454700553553&ref=sharing",
      "https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Fvideo.php%3Fv%3D10152454700553553&show_text=false",
    ],
    [
      "Threads",
      "https://www.threads.net/@zuck/post/CuW6-7KyXme?xmt=abc",
      "https://www.threads.com/@zuck/post/CuW6-7KyXme/embed",
    ],
    [
      "Mastodon",
      "https://mstdn.jp/@user_1/109251632999281181",
      "https://mstdn.jp/@user_1/109251632999281181/embed",
    ],
    [
      "Bluesky",
      `https://bsky.app/profile/${DID}/post/3l6oveex3ii2l?ref_src=embed`,
      `https://embed.bsky.app/embed/${DID}/app.bsky.feed.post/3l6oveex3ii2l`,
    ],
  ])("%s の %s を公式の埋め込みにする", (provider, input, src) => {
    expect(findSiteEmbed(new URL(input))).toMatchObject({ provider, src });
  });

  it("表示に使う題名と大きさを返す", () => {
    expect(findSiteEmbed(new URL("https://note.com/ruindig/n/n523d7ec4d403"))).toEqual({
      provider: "note",
      title: "note の記事",
      src: "https://note.com/embed/notes/n523d7ec4d403",
      size: 400,
    });
    expect(
      findSiteEmbed(new URL("https://www.docswell.com/s/ku-suke/LK7J5V-hello-docswell"))?.size,
    ).toBe("landscape");
  });

  it.each([
    ["ウェブに公開していない文書", "https://docs.google.com/document/d/1AbCdEf/edit?usp=sharing"],
    ["ウェブに公開していない資料", "https://docs.google.com/presentation/d/1AbCdEf/embed"],
    ["編集用のフォーム", "https://docs.google.com/forms/d/1AbCdEf/viewform"],
    ["通常の地図 URL", "https://www.google.com/maps/place/Tokyo/@35.68,139.76,17z"],
    ["地図の短縮 URL", "https://maps.app.goo.gl/AbCdEf123"],
    ["形式の違う地図データ", "https://www.google.com/maps/embed?pb=https://evil.example"],
    ["編集用のマイマップ", "https://www.google.com/maps/d/edit?mid=1AbC"],
    ["ID のない Speaker Deck", "https://speakerdeck.com/holman/git-and-github-secrets"],
    ["キーのない SlideShare", "https://www.slideshare.net/slideshow/document-3770696/3770696"],
    ["note の利用者ページ", "https://note.com/ruindig"],
    ["Reddit の短縮 URL", "https://www.reddit.com/r/reactjs/s/AbCdEf"],
    ["Facebook グループの投稿", "https://www.facebook.com/groups/123/posts/456/"],
    ["投稿者のない Facebook の投稿", "https://www.facebook.com/permalink.php?story_fbid=123"],
    ["未確認の Mastodon サーバー", "https://social.example/@user/109251632999281181"],
    [
      "別サーバーの Mastodon 投稿",
      "https://mastodon.social/@user@other.example/109251632999281181",
    ],
    ["ハンドルの Bluesky", "https://bsky.app/profile/bsky.app/post/3l6oveex3ii2l"],
    ["親ドメインが要る Twitch", "https://www.twitch.tv/videos/40464143"],
    ["対象外のサイト", "https://example.com/"],
  ])("%s は OG カードに任せる", (_name, input) => {
    expect(findSiteEmbed(new URL(input))).toBeNull();
  });

  it.each([
    "http://note.com/ruindig/n/n523d7ec4d403",
    "https://note.com:8443/ruindig/n/n523d7ec4d403",
    "https://user@note.com/ruindig/n/n523d7ec4d403",
    "https://:pass@note.com/ruindig/n/n523d7ec4d403",
    "https://note.com.evil.example/ruindig/n/n523d7ec4d403",
    "https://evil-note.com/ruindig/n/n523d7ec4d403",
    "https://note.com/ruindig/n/n523d7ec4d403%22onload=",
    "https://note.com/ruindig/n/n523d7ec4d403/extra",
    "javascript:alert(1)",
  ])("信頼できない URL %s を拒む", (input) => {
    expect(findSiteEmbed(new URL(input))).toBeNull();
  });

  it("不正な追加パラメータは埋め込み先に渡さない", () => {
    const url = new URL("https://www.figma.com/design/nrPSsILSYjesyc5UHjYYa4/x");
    url.searchParams.set("node-id", "1-2&embed-host=evil");
    expect(findSiteEmbed(url)?.src).toBe(
      "https://embed.figma.com/design/nrPSsILSYjesyc5UHjYYa4?embed-host=utopi-a",
    );
  });
});
