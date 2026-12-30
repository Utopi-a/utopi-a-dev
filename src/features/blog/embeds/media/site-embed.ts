import type { Embed } from "./embed-card";

type SiteRule = Omit<Embed, "src"> & {
  hosts: string[];
  path: RegExp;
  /** 埋め込みに必要な値が query に無いときは null を返す。 */
  buildSrc: (match: { ids: string[]; url: URL }) => string | null;
};

const FACEBOOK_HOSTS = ["www.facebook.com", "facebook.com", "m.facebook.com"];

// 「ウェブに公開」で発行される ID だけを通す。通常の /d/<ファイル ID> は非公開のことがあるので扱わない
const PUBLISHED_ID = "(2PACX-[\\w-]+)";

const SITE_RULES: SiteRule[] = [
  {
    provider: "Google スライド",
    title: "Google スライドの資料",
    size: "landscape",
    hosts: ["docs.google.com"],
    path: new RegExp(`^/presentation/d/e/${PUBLISHED_ID}/(?:pub|embed|pubembed)$`),
    buildSrc: ({ ids: [id] }) =>
      `https://docs.google.com/presentation/d/e/${id}/embed?start=false&loop=false`,
  },
  {
    provider: "Google ドキュメント",
    title: "Google ドキュメントの文書",
    size: 600,
    hosts: ["docs.google.com"],
    path: new RegExp(`^/document/d/e/${PUBLISHED_ID}/pub$`),
    buildSrc: ({ ids: [id] }) => `https://docs.google.com/document/d/e/${id}/pub?embedded=true`,
  },
  {
    provider: "Google スプレッドシート",
    title: "Google スプレッドシートの表",
    size: 480,
    hosts: ["docs.google.com"],
    path: new RegExp(`^/spreadsheets/d/e/${PUBLISHED_ID}/pubhtml$`),
    buildSrc: ({ ids: [id], url }) => {
      const gid = findParam({ url, name: "gid", pattern: /^\d+$/ });
      const sheet = gid ? `gid=${gid}&single=true&` : "";
      return `https://docs.google.com/spreadsheets/d/e/${id}/pubhtml?${sheet}widget=true&headers=false`;
    },
  },
  {
    provider: "Google フォーム",
    title: "Google フォーム",
    size: 640,
    hosts: ["docs.google.com"],
    path: /^\/forms\/d\/e\/(1FAIpQL[\w-]+)\/viewform$/,
    buildSrc: ({ ids: [id] }) => `https://docs.google.com/forms/d/e/${id}/viewform?embedded=true`,
  },
  {
    provider: "Google マップ",
    title: "Google マップの地図",
    size: 450,
    hosts: ["www.google.com"],
    path: /^\/maps\/embed$/,
    buildSrc: ({ url }) => {
      const pb = findParam({ url, name: "pb", pattern: /^(?:!\d+[a-z][^!]*)+$/ });
      return pb && `https://www.google.com/maps/embed?pb=${encodeURIComponent(pb)}`;
    },
  },
  {
    provider: "Google マイマップ",
    title: "Google マイマップの地図",
    size: 480,
    hosts: ["www.google.com"],
    path: /^\/maps\/d\/(?:u\/\d+\/)?(?:viewer|embed)$/,
    buildSrc: ({ url }) => {
      const mid = findParam({ url, name: "mid", pattern: /^[\w.-]+$/ });
      return mid && `https://www.google.com/maps/d/embed?mid=${mid}`;
    },
  },
  {
    provider: "Figma",
    title: "Figma のファイル",
    size: 450,
    hosts: ["www.figma.com", "figma.com", "embed.figma.com"],
    path: /^\/(file|design|board|proto|slides|deck)\/([A-Za-z0-9]+)(?:\/[^/]*)?$/,
    buildSrc: ({ ids: [kind, key], url }) => {
      const nodeId = findParam({ url, name: "node-id", pattern: /^\d+[-:]\d+$/ });
      const node = nodeId ? `&node-id=${nodeId.replace(":", "-")}` : "";
      // /file/ は /design/ の旧称で、埋め込み用のホストは新しい方だけを受け付ける
      return `https://embed.figma.com/${kind === "file" ? "design" : kind}/${key}?embed-host=utopi-a${node}`;
    },
  },
  {
    provider: "CodePen",
    title: "CodePen のデモ",
    size: 450,
    hosts: ["codepen.io"],
    path: /^\/((?:team\/)?[\w-]+)\/(?:pen|full|details|embed)\/([A-Za-z0-9]+)\/?$/,
    buildSrc: ({ ids: [owner, id] }) =>
      `https://codepen.io/${owner}/embed/${id}?default-tab=result`,
  },
  {
    provider: "CodeSandbox",
    title: "CodeSandbox のデモ",
    size: 500,
    hosts: ["codesandbox.io"],
    path: /^\/(?:s|embed)\/([\w-]+)\/?$/,
    buildSrc: ({ ids: [id] }) => `https://codesandbox.io/embed/${id}`,
  },
  {
    provider: "CodeSandbox",
    title: "CodeSandbox のデモ",
    size: 500,
    hosts: ["codesandbox.io"],
    path: /^\/p\/sandbox\/([\w-]+)\/?$/,
    buildSrc: ({ ids: [id] }) => `https://codesandbox.io/p/sandbox/${id}`,
  },
  {
    provider: "StackBlitz",
    title: "StackBlitz のデモ",
    size: 500,
    hosts: ["stackblitz.com"],
    path: /^\/edit\/([\w-]+)\/?$/,
    buildSrc: ({ ids: [id] }) => `https://stackblitz.com/edit/${id}?embed=1`,
  },
  {
    provider: "Scratch",
    title: "Scratch の作品",
    size: 402,
    hosts: ["scratch.mit.edu"],
    path: /^\/projects\/(\d+)(?:\/(?:editor|embed))?\/?$/,
    buildSrc: ({ ids: [id] }) => `https://scratch.mit.edu/projects/${id}/embed`,
  },
  {
    // 共有 URL には player の ID が含まれないため、埋め込みコードの URL だけを扱う
    provider: "Speaker Deck",
    title: "Speaker Deck の資料",
    size: "landscape",
    hosts: ["speakerdeck.com"],
    path: /^\/player\/([0-9a-f]+)$/,
    buildSrc: ({ ids: [id] }) => `https://speakerdeck.com/player/${id}`,
  },
  {
    provider: "SlideShare",
    title: "SlideShare の資料",
    size: "landscape",
    hosts: ["www.slideshare.net"],
    path: /^\/slideshow\/embed_code\/key\/([A-Za-z0-9]+)$/,
    buildSrc: ({ ids: [key] }) => `https://www.slideshare.net/slideshow/embed_code/key/${key}`,
  },
  {
    provider: "ドクセル",
    title: "ドクセルの資料",
    size: "landscape",
    hosts: ["www.docswell.com"],
    path: /^\/(?:s\/[\w-]+|slide)\/([A-Z0-9]+)(?:-[^/]*|\/embed)?$/,
    buildSrc: ({ ids: [id] }) => `https://www.docswell.com/slide/${id}/embed`,
  },
  {
    provider: "note",
    title: "note の記事",
    size: 400,
    hosts: ["note.com"],
    path: /^\/(?:\w+\/n|embed\/notes)\/(n[0-9a-f]+)\/?$/,
    buildSrc: ({ ids: [id] }) => `https://note.com/embed/notes/${id}`,
  },
  {
    provider: "Reddit",
    title: "Reddit の投稿",
    size: 500,
    hosts: ["www.reddit.com", "reddit.com", "old.reddit.com", "embed.reddit.com"],
    path: /^\/r\/(\w+)\/comments\/([a-z0-9]+)(?:\/[^/]*)?\/?$/,
    buildSrc: ({ ids: [community, id] }) =>
      `https://embed.reddit.com/r/${community}/comments/${id}/`,
  },
  {
    provider: "Facebook",
    title: "Facebook の投稿",
    size: 600,
    hosts: FACEBOOK_HOSTS,
    path: /^\/([\w.-]+)\/posts\/(?:[^/]+\/)?(\d+|pfbid\w+)\/?$/,
    buildSrc: ({ ids: [page, id] }) =>
      buildFacebookSrc({ plugin: "post", href: `https://www.facebook.com/${page}/posts/${id}` }),
  },
  {
    provider: "Facebook",
    title: "Facebook の投稿",
    size: 600,
    hosts: FACEBOOK_HOSTS,
    path: /^\/(?:permalink|story)\.php$/,
    buildSrc: ({ url }) => {
      const story = findParam({ url, name: "story_fbid", pattern: /^(?:\d+|pfbid\w+)$/ });
      const owner = findParam({ url, name: "id", pattern: /^\d+$/ });
      if (!story || !owner) return null;
      const href = `https://www.facebook.com/permalink.php?story_fbid=${story}&id=${owner}`;
      return buildFacebookSrc({ plugin: "post", href });
    },
  },
  {
    provider: "Facebook",
    title: "Facebook の動画",
    size: "landscape",
    hosts: FACEBOOK_HOSTS,
    path: /^\/([\w.-]+)\/videos\/(?:[^/]+\/)?(\d+)\/?$/,
    buildSrc: ({ ids: [page, id] }) =>
      buildFacebookSrc({ plugin: "video", href: `https://www.facebook.com/${page}/videos/${id}/` }),
  },
  {
    provider: "Facebook",
    title: "Facebook の動画",
    size: "landscape",
    hosts: FACEBOOK_HOSTS,
    path: /^\/(?:watch\/?|video\.php)$/,
    buildSrc: ({ url }) => {
      const id = findParam({ url, name: "v", pattern: /^\d+$/ });
      return (
        id &&
        buildFacebookSrc({ plugin: "video", href: `https://www.facebook.com/video.php?v=${id}` })
      );
    },
  },
  {
    provider: "Threads",
    title: "Threads の投稿",
    size: 600,
    hosts: ["www.threads.com", "threads.com", "www.threads.net", "threads.net"],
    path: /^\/@([\w.]+)\/post\/([\w-]+)(?:\/embed)?\/?$/,
    buildSrc: ({ ids: [user, id] }) => `https://www.threads.com/@${user}/post/${id}/embed`,
  },
  {
    provider: "Mastodon",
    title: "Mastodon の投稿",
    size: 500,
    // 誰でも立てられるサービスなので、埋め込みの表示を確かめたサーバーだけを許可する
    hosts: [
      "mastodon.social",
      "mastodon.online",
      "mstdn.social",
      "mstdn.jp",
      "pawoo.net",
      "fedibird.com",
    ],
    path: /^\/@(\w+)\/(\d+)(?:\/embed)?\/?$/,
    buildSrc: ({ ids: [user, id], url }) => `https://${url.hostname}/@${user}/${id}/embed`,
  },
  {
    // 埋め込みは DID でしか表示できず、ハンドルから DID を求めるには通信が要る
    provider: "Bluesky",
    title: "Bluesky の投稿",
    size: 500,
    hosts: ["bsky.app"],
    path: /^\/profile\/(did:plc:[a-z2-7]{24})\/post\/([a-z2-7]{13})\/?$/,
    buildSrc: ({ ids: [did, id] }) =>
      `https://embed.bsky.app/embed/${did}/app.bsky.feed.post/${id}`,
  },
];

/** 公開 URL を各サービスの公式な埋め込み URL に変換する。対応しない URL は null。 */
export function findSiteEmbed(url: URL): Embed | null {
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;

  for (const { hosts, path, buildSrc, ...embed } of SITE_RULES) {
    if (!hosts.includes(url.hostname)) continue;
    const match = path.exec(url.pathname);
    if (!match) continue;
    const src = buildSrc({ ids: match.slice(1), url });
    return src ? { ...embed, src } : null;
  }
  return null;
}

function findParam({ url, name, pattern }: { url: URL; name: string; pattern: RegExp }) {
  const value = url.searchParams.get(name);
  return value && pattern.test(value) ? value : null;
}

function buildFacebookSrc({ plugin, href }: { plugin: "post" | "video"; href: string }) {
  return `https://www.facebook.com/plugins/${plugin}.php?href=${encodeURIComponent(href)}&show_text=${plugin === "post"}`;
}
