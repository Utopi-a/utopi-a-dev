import type { Embed } from "./embed-card";

type AudioRule = {
  provider: string;
  hosts: string[];
  path: RegExp;
  build: (match: { ids: string[]; url: URL }) => Omit<Embed, "provider"> | null;
};

const AMAZON_ASIN = /^B0[A-Z\d]{8}$/;

const AUDIO_RULES: AudioRule[] = [
  {
    provider: "stand.fm",
    hosts: ["stand.fm"],
    path: /^\/(?:embed\/)?episodes\/([\da-f]{24})\/?$/,
    build: ({ ids: [id] }) => ({
      title: "stand.fm の放送",
      src: `https://stand.fm/embed/episodes/${id}`,
      // 公式の埋め込みコードは 190px で、幅 480px 以下の端末だけ 230px にしている
      size: 230,
    }),
  },
  {
    provider: "Voicy",
    hosts: ["voicy.jp"],
    path: /^\/(?:embed\/)?channel\/(\d{1,12})\/(\d{1,12})\/?$/,
    build: ({ ids: [channel, story] }) => ({
      title: "Voicy の放送",
      src: `https://voicy.jp/embed/channel/${channel}/${story}`,
      size: 385,
    }),
  },
  {
    provider: "Radiotalk",
    hosts: ["radiotalk.jp"],
    path: /^\/(?:talk|embed)\/(\d{1,12})\/?$/,
    build: ({ ids: [id] }) => ({
      title: "Radiotalk のトーク",
      src: `https://radiotalk.jp/embed/${id}?color=white`,
      size: 176,
    }),
  },
  {
    provider: "LISTEN",
    hosts: ["listen.style"],
    path: /^\/p\/([\w-]{1,64})(?:\/player)?\/?$/,
    build: ({ ids: [show] }) => ({
      title: "LISTEN の番組",
      src: `https://listen.style/p/${show}/player`,
      size: 400,
    }),
  },
  {
    provider: "LISTEN",
    hosts: ["listen.style"],
    // エピソードの ID は 8 文字で、同じ位置に来る letter・rss・search などのページと長さで区別できる
    path: /^\/p\/([\w-]{1,64})\/([a-z\d]{8})(?:\/player)?\/?$/,
    build: ({ ids: [show, episode] }) => ({
      title: "LISTEN のエピソード",
      src: `https://listen.style/p/${show}/${episode}/player`,
      size: 178,
    }),
  },
  {
    provider: "Amazon Music",
    hosts: ["music.amazon.co.jp", "music.amazon.com"],
    path: /^\/(albums|tracks|playlists)\/(B0[A-Z\d]{8})\/?$/,
    build: ({ ids: [kind, asin], url }) => {
      const trackAsin = kind === "albums" ? url.searchParams.get("trackAsin") : null;
      const track = trackAsin && AMAZON_ASIN.test(trackAsin) ? trackAsin : null;
      const label = { albums: "アルバム", tracks: "曲", playlists: "プレイリスト" }[kind];
      return {
        title: `Amazon Music の${track ? "曲" : label}`,
        src: `https://${url.hostname}/embed/${track ?? asin}/`,
        size: 352,
      };
    },
  },
  {
    provider: "Deezer",
    hosts: ["www.deezer.com", "deezer.com"],
    path: /^\/(?:[a-z]{2}\/)?(track|episode|album|playlist|show)\/(\d{1,20})\/?$/,
    build: ({ ids: [kind, id] }) => {
      const isSingle = kind === "track" || kind === "episode";
      return {
        title: `Deezer の${{ track: "曲", episode: "エピソード", album: "アルバム", playlist: "プレイリスト", show: "番組" }[kind]}`,
        src: `https://widget.deezer.com/widget/dark/${kind}/${id}?autoplay=false&radius=true&tracklist=${!isSingle}`,
        size: isSingle ? 150 : 300,
      };
    },
  },
  {
    provider: "TIDAL",
    hosts: ["tidal.com", "www.tidal.com", "listen.tidal.com"],
    path: /^\/(?:browse\/)?(track|album)\/(\d{1,20})(?:\/u)?\/?$/,
    build: ({ ids: [kind, id] }) => ({
      title: `TIDAL の${kind === "track" ? "曲" : "アルバム"}`,
      src: `https://embed.tidal.com/${kind}s/${id}`,
      size: kind === "track" ? 120 : 275,
    }),
  },
  {
    provider: "TIDAL",
    hosts: ["tidal.com", "www.tidal.com", "listen.tidal.com"],
    path: /^\/(?:browse\/)?playlist\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?:\/u)?\/?$/,
    build: ({ ids: [id] }) => ({
      title: "TIDAL のプレイリスト",
      src: `https://embed.tidal.com/playlists/${id}`,
      size: 275,
    }),
  },
  {
    provider: "Audiomack",
    hosts: ["audiomack.com", "www.audiomack.com"],
    path: /^\/(?!embed\/)([\w.-]{1,100})\/(song|album|playlist)\/([\w.-]{1,200})\/?$/,
    build: ({ ids: [artist, kind, slug] }) => ({
      title: `Audiomack の${{ song: "曲", album: "アルバム", playlist: "プレイリスト" }[kind]}`,
      src: `https://audiomack.com/embed/${kind}/${artist}/${slug}`,
      size: kind === "song" ? 252 : 352,
    }),
  },
  {
    // 公開ページの URL には番号が含まれないため、埋め込みコードの URL だけを扱う
    provider: "Bandcamp",
    hosts: ["bandcamp.com"],
    path: /^\/EmbeddedPlayer\/(?:v=2\/)?((?:album|track)=\d{1,12})(?:\/[\w=.-]+)*\/?$/,
    build: ({ ids: [item], url }) => {
      const track = /\/(track=\d{1,12})(?:\/|$)/.exec(url.pathname)?.[1];
      return {
        title: `Bandcamp の${track ? "曲" : "アルバム"}`,
        src: `https://bandcamp.com/EmbeddedPlayer/${track ?? item}/size=large/tracklist=false/artwork=small/`,
        size: 120,
      };
    },
  },
  {
    provider: "Spreaker",
    hosts: ["www.spreaker.com", "spreaker.com"],
    path: /^\/(episode|podcast)\/(?:[^/]+--)?(\d{1,12})\/?$/,
    build: ({ ids: [kind, id] }) => ({
      title: `Spreaker の${kind === "episode" ? "エピソード" : "番組"}`,
      src: `https://widget.spreaker.com/player?${kind === "episode" ? "episode_id" : "show_id"}=${id}&theme=light&playlist=false`,
      size: 200,
    }),
  },
  {
    provider: "Podbean",
    hosts: ["www.podbean.com", "podbean.com"],
    path: /^\/(?:ew|media\/share)\/pb-([a-z\d]{1,12}-[a-z\d]{1,12})\/?$/,
    build: ({ ids: [id] }) => buildPodbeanEmbed(id),
  },
  {
    provider: "Podbean",
    hosts: ["www.podbean.com"],
    path: /^\/player-v2\/?$/,
    build: ({ url }) => {
      const id = /^([a-z\d]{1,12}-[a-z\d]{1,12})(?:-pb)?$/.exec(
        url.searchParams.get("i") ?? "",
      )?.[1];
      return id ? buildPodbeanEmbed(id) : null;
    },
  },
  {
    provider: "Audioboom",
    hosts: ["audioboom.com", "www.audioboom.com"],
    path: /^\/posts\/(\d{1,12})(?:-[^/]*)?\/?$/,
    build: ({ ids: [id] }) => ({
      title: "Audioboom のエピソード",
      src: `https://embeds.audioboom.com/posts/${id}/embed?v=202301`,
      size: 95,
    }),
  },
  {
    provider: "Transistor",
    hosts: ["share.transistor.fm"],
    path: /^\/[se]\/([\da-f]{8})\/?$/,
    build: ({ ids: [id] }) => ({
      title: "Transistor のエピソード",
      src: `https://share.transistor.fm/e/${id}`,
      size: 180,
    }),
  },
  {
    provider: "Acast",
    hosts: ["play.acast.com"],
    path: /^\/s\/([\w-][\w.-]{0,199})\/([\w-][\w.-]{0,199})\/?$/,
    build: ({ ids: [show, episode] }) => buildAcastEmbed({ show, episode }),
  },
  {
    provider: "Acast",
    hosts: ["shows.acast.com"],
    path: /^\/([\w-][\w.-]{0,199})\/episodes\/([\w-][\w.-]{0,199})\/?$/,
    build: ({ ids: [show, episode] }) => buildAcastEmbed({ show, episode }),
  },
  {
    provider: "Acast",
    hosts: ["embed.acast.com"],
    path: /^\/([\w-][\w.-]{0,199})\/([\w-][\w.-]{0,199})\/?$/,
    build: ({ ids: [show, episode] }) => buildAcastEmbed({ show, episode }),
  },
];

/** 音声・ポッドキャストの公開 URL を各サービスの埋め込み URL に変換する。対応しない URL は null。 */
export function findAudioEmbed(url: URL): Embed | null {
  for (const { provider, hosts, path, build } of AUDIO_RULES) {
    const match = hosts.includes(url.hostname) && path.exec(url.pathname);
    if (!match) continue;
    const embed = build({ ids: match.slice(1), url });
    return embed && { provider, ...embed };
  }
  return null;
}

function buildPodbeanEmbed(id: string) {
  return {
    title: "Podbean のエピソード",
    src: `https://www.podbean.com/player-v2/?i=${id}-pb`,
    size: 150,
  };
}

function buildAcastEmbed({ show, episode }: { show: string; episode: string }) {
  return {
    title: "Acast のエピソード",
    src: `https://embed.acast.com/${show}/${episode}`,
    size: 180,
  };
}
