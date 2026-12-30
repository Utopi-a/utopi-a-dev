import { siteMetadataConfig } from "@/features/portfolio/site-metadata";
import type { Embed } from "./embed-card";

type CommunityRule = Omit<Embed, "src"> & {
  hosts: string[];
  path: RegExp;
  /** 埋め込みに必要な値が query に無いときは null を返す。 */
  buildSrc: (match: { ids: string[]; url: URL }) => string | null;
};

const TWITCH_HOSTS = ["www.twitch.tv", "twitch.tv", "m.twitch.tv"];
const TWITCH_TIME = /^(?=\d)(?:\d{1,3}h)?(?:\d{1,3}m)?(?:\d{1,6}s)?$/;
const SECONDS = /^\d{1,6}$/;

const COMMUNITY_RULES: CommunityRule[] = [
  {
    provider: "Twitch",
    title: "Twitch の動画",
    size: "landscape",
    hosts: TWITCH_HOSTS,
    path: /^\/(?:videos|\w+\/v(?:ideo)?)\/(\d+)\/?$/,
    buildSrc: ({ ids: [id], url }) => {
      const time = findParam({ url, name: "t", pattern: TWITCH_TIME });
      return buildTwitchSrc({
        base: "https://player.twitch.tv/",
        params: { video: `v${id}`, ...(time && { time }) },
      });
    },
  },
  {
    provider: "Twitch",
    title: "Twitch のコレクション",
    size: "landscape",
    hosts: TWITCH_HOSTS,
    path: /^\/collections\/([\w-]+)\/?$/,
    buildSrc: ({ ids: [collection] }) =>
      buildTwitchSrc({ base: "https://player.twitch.tv/", params: { collection } }),
  },
  {
    provider: "Twitch",
    title: "Twitch のクリップ",
    size: "landscape",
    hosts: TWITCH_HOSTS,
    path: /^\/\w+\/clip\/([\w-]+)\/?$/,
    buildSrc: buildTwitchClipSrc,
  },
  {
    provider: "Twitch",
    title: "Twitch のクリップ",
    size: "landscape",
    hosts: ["clips.twitch.tv"],
    path: /^\/(?!embed\/?$)([\w-]+)\/?$/,
    buildSrc: buildTwitchClipSrc,
  },
  {
    provider: "Twitch",
    title: "Twitch の配信",
    size: "landscape",
    hosts: TWITCH_HOSTS,
    path: /^\/(?!(?:collections|directory|downloads|drops|friends|inventory|jobs|login|prime|privacy|products|search|settings|signup|store|subscriptions|turbo|videos|wallet)\/?$)(\w{3,25})\/?$/i,
    buildSrc: ({ ids: [channel] }) =>
      buildTwitchSrc({ base: "https://player.twitch.tv/", params: { channel } }),
  },
  {
    provider: "Kick",
    title: "Kick の配信",
    size: "landscape",
    hosts: ["kick.com", "www.kick.com", "player.kick.com"],
    path: /^\/(?!(?:about|browse|categories|category|clips|community-guidelines|dashboard|following|privacy-policy|search|settings|terms-of-service)\/?$)([\w-]+)\/?$/i,
    buildSrc: ({ ids: [channel] }) => `https://player.kick.com/${channel}`,
  },
  {
    // 録画の埋め込みは、公開中のものでも再生できないことが多いので配信だけを扱う
    provider: "ツイキャス",
    title: "ツイキャスの配信",
    size: "landscape",
    hosts: ["twitcasting.tv", "www.twitcasting.tv"],
    path: /^\/(?!(?:about|login|mypage|ranking|search|terms)\/?$)((?:[cfgi]:)?\w+)(?:\/embeddedplayer\/live)?\/?$/,
    buildSrc: ({ ids: [user] }) => `https://twitcasting.tv/${user}/embeddedplayer/live`,
  },
  {
    provider: "ニコニコ生放送",
    title: "ニコニコ生放送の番組",
    size: 262,
    hosts: ["live.nicovideo.jp", "sp.live.nicovideo.jp"],
    path: /^\/(?:watch|embed)\/(lv\d+)\/?$/,
    buildSrc: ({ ids: [id] }) => `https://live.nicovideo.jp/embed/${id}`,
  },
  {
    provider: "bilibili",
    title: "bilibili の動画",
    size: "landscape",
    hosts: ["www.bilibili.com", "bilibili.com", "m.bilibili.com"],
    path: /^\/video\/(BV[A-Za-z0-9]{10}|av\d+)\/?$/,
    buildSrc: ({ ids: [id], url }) => {
      const video = id.startsWith("av") ? `aid=${id.slice(2)}` : `bvid=${id}`;
      const part = findParam({ url, name: "p", pattern: /^[1-9]\d{0,3}$/ });
      const start = findParam({ url, name: "t", pattern: SECONDS });
      return `https://player.bilibili.com/player.html?${video}&autoplay=0${part ? `&p=${part}` : ""}${start ? `&t=${start}` : ""}`;
    },
  },
  {
    // 共有 URL には、埋め込みに必須のプレーヤー ID が含まれない
    provider: "Dailymotion",
    title: "Dailymotion の動画",
    size: "landscape",
    hosts: ["geo.dailymotion.com"],
    path: /^\/player\/(x[a-z0-9]+)\.html$/,
    buildSrc: ({ ids: [player], url }) => {
      const video = findParam({ url, name: "video", pattern: /^[xk][A-Za-z0-9]+$/ });
      return video ? `https://geo.dailymotion.com/player/${player}.html?video=${video}` : null;
    },
  },
  {
    provider: "Streamable",
    title: "Streamable の動画",
    size: "landscape",
    hosts: ["streamable.com", "www.streamable.com"],
    path: /^\/(?:[eo]\/)?(?!(?:about|api|blog|business|contact|help|login|pricing|privacy|settings|signup|terms|upgrade|videos)\/?$)([a-z0-9]{3,8})\/?$/,
    buildSrc: ({ ids: [id] }) => `https://streamable.com/e/${id}?autoplay=0`,
  },
  {
    provider: "Loom",
    title: "Loom の動画",
    size: "landscape",
    hosts: ["www.loom.com", "loom.com"],
    path: /^\/(?:share|embed)\/(?:[\w-]+-)?([0-9a-f]{32})\/?$/,
    buildSrc: ({ ids: [id], url }) => {
      const start = findParam({ url, name: "t", pattern: SECONDS });
      return `https://www.loom.com/embed/${id}${start ? `?t=${start}s` : ""}`;
    },
  },
  {
    provider: "TED",
    title: "TED の講演",
    size: "landscape",
    hosts: ["www.ted.com", "ted.com", "embed.ted.com"],
    // 講演の名前には必ず _ が入り、一覧などのページには入らない
    path: /^\/talks\/([a-z0-9-]+_\w+)\/?$/,
    buildSrc: ({ ids: [slug], url }) => {
      const language = findParam({ url, name: "language", pattern: /^[a-z]{2,3}(?:-[a-z]{2})?$/ });
      return `https://embed.ted.com/talks/${slug}${language ? `?language=${language}` : ""}`;
    },
  },
  {
    // /details/ は埋め込めないコレクションにも使われ、URL では見分けられない
    provider: "Internet Archive",
    title: "Internet Archive の資料",
    size: "landscape",
    hosts: ["archive.org"],
    path: /^\/embed\/([A-Za-z0-9][\w.-]*)\/?$/,
    buildSrc: ({ ids: [id] }) => `https://archive.org/embed/${id}`,
  },
  {
    provider: "Pinterest",
    title: "Pinterest のピン",
    size: 600,
    hosts: [
      "www.pinterest.com",
      "pinterest.com",
      "jp.pinterest.com",
      "www.pinterest.jp",
      "pinterest.jp",
    ],
    path: /^\/pin\/(?:[^/]+--)?(\d+)\/?$/,
    buildSrc: ({ ids: [id] }) => `https://assets.pinterest.com/ext/embed.html?id=${id}`,
  },
  {
    provider: "Misskey",
    title: "Misskey のノート",
    size: 400,
    // 誰でも立てられるサービスなので、埋め込みの表示を許しているサーバーだけを通す。
    // misskey.io は埋め込みに対応していない
    hosts: [
      "misskey.design",
      "misskey.systems",
      "misskey.art",
      "misskey.gg",
      "misskey.cloud",
      "misskey.resonite.love",
      "oekakiskey.com",
      "sushi.ski",
      "voskey.icalo.net",
    ],
    path: /^\/(?:embed\/)?notes\/([a-z0-9]{10,32})\/?$/,
    buildSrc: ({ ids: [id], url }) => `https://${url.hostname}/embed/notes/${id}`,
  },
  {
    provider: "LinkedIn",
    title: "LinkedIn の投稿",
    size: 600,
    hosts: ["www.linkedin.com", "linkedin.com", "jp.linkedin.com"],
    path: /^\/(?:embed\/)?feed\/update\/urn:li:(share|activity|ugcPost):(\d+)\/?$/,
    buildSrc: buildLinkedInSrc,
  },
  {
    provider: "LinkedIn",
    title: "LinkedIn の投稿",
    size: 600,
    hosts: ["www.linkedin.com", "linkedin.com", "jp.linkedin.com"],
    path: /^\/posts\/[^/]+-(share|activity|ugcPost)-(\d+)-[\w-]+\/?$/,
    buildSrc: buildLinkedInSrc,
  },
  {
    provider: "Telegram",
    title: "Telegram の投稿",
    size: 500,
    hosts: ["t.me"],
    path: /^\/(?:s\/)?([A-Za-z]\w{3,31})\/(\d+)\/?$/,
    buildSrc: ({ ids: [channel, id] }) => `https://t.me/${channel}/${id}?embed=1`,
  },
  {
    provider: "GIPHY",
    title: "GIPHY の GIF",
    size: "landscape",
    hosts: ["giphy.com", "www.giphy.com"],
    path: /^\/(?:gifs|embed)\/(?:[^/]+-)?([A-Za-z0-9]{10,})\/?$/,
    buildSrc: ({ ids: [id] }) => `https://giphy.com/embed/${id}`,
  },
];

/** SNS と動画・配信サービスの公開 URL を、公式の埋め込み URL に変換する。対応しない URL は null。 */
export function findCommunityEmbed(url: URL): Embed | null {
  for (const { hosts, path, buildSrc, ...embed } of COMMUNITY_RULES) {
    const match = hosts.includes(url.hostname) && path.exec(decodeColons(url.pathname));
    if (!match) continue;
    const src = buildSrc({ ids: match.slice(1), url });
    return src ? { ...embed, src } : null;
  }
  return null;
}

/** 共有ボタンによっては、LinkedIn の urn やツイキャスの ID の : が %3A になる。 */
function decodeColons(pathname: string) {
  return pathname.replace(/%3A/gi, ":");
}

function findParam({ url, name, pattern }: { url: URL; name: string; pattern: RegExp }) {
  const value = url.searchParams.get(name);
  return value && pattern.test(value) ? value : null;
}

/** Twitch は、表示元のドメインが parent に無いと表示を拒む。 */
function buildTwitchSrc({ base, params }: { base: string; params: Record<string, string> }) {
  const query = new URLSearchParams({ ...params, autoplay: "false" });
  query.append("parent", new URL(siteMetadataConfig.siteUrl).hostname);
  if (process.env.NODE_ENV !== "production") query.append("parent", "localhost");
  return `${base}?${query}`;
}

function buildTwitchClipSrc({ ids: [clip] }: { ids: string[] }) {
  return buildTwitchSrc({ base: "https://clips.twitch.tv/embed", params: { clip } });
}

/** 同じ投稿でも種類ごとに番号が違うので、URL にある種類のまま渡す。 */
function buildLinkedInSrc({ ids: [kind, id] }: { ids: string[] }) {
  return `https://www.linkedin.com/embed/feed/update/urn:li:${kind}:${id}`;
}
