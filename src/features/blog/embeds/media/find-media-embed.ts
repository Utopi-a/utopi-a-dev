import type { Embed } from "@/features/blog/embeds/media/embed-card";
import { findAudioEmbed } from "./audio-embed";
import { findCommunityEmbed } from "./community-embed";
import { findDeveloperEmbed } from "./developer-embed";
import { findDocumentEmbed } from "./document-embed";
import { findNumberedSlideShare } from "./oembed";
import { findSiteEmbed } from "./site-embed";

type FindEmbed = (url: URL) => Embed | null;

const youtubeVideoId = /^[\w-]{11}$/;
/** 自動生成のミックス（RD）や「後で見る」（WL）は本人にしか再生できないので、共有できる一覧だけを通す */
const youtubePlaylistId = /^(?:PL|UU|FL|OLAK5uy_|RDCLAK5uy_)[\w-]{10,64}$/;

/** `90`、`90s`、`1h2m3s` を秒にする。 */
function parseSeconds(value: string | null) {
  const match = /^(?:(\d{1,3})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s?)?$/.exec(value ?? "");
  if (!match) return 0;
  const [hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0));
  return hours * 3600 + minutes * 60 + seconds;
}

function buildSrc(base: string, params: Record<string, string | number | null | undefined>) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) if (value) query.set(name, String(value));
  return query.size > 0 ? `${base}?${query}` : base;
}

function buildYoutubeEmbed({
  videoId,
  isShort = false,
  params,
}: {
  videoId: string | null | undefined;
  isShort?: boolean;
  params: URLSearchParams;
}): Embed | null {
  if (!videoId || !youtubeVideoId.test(videoId)) return null;
  const list = params.get("list");
  return {
    provider: "YouTube",
    title: "YouTube の動画",
    src: buildSrc(`https://www.youtube-nocookie.com/embed/${videoId}`, {
      start: parseSeconds(params.get("t") ?? params.get("start")),
      list: list && youtubePlaylistId.test(list) ? list : null,
    }),
    size: isShort ? "portrait" : "landscape",
  };
}

const findYoutube: FindEmbed = ({ pathname, searchParams: params }) => {
  if (pathname === "/watch") return buildYoutubeEmbed({ videoId: params.get("v"), params });
  if (pathname === "/playlist") {
    const list = params.get("list");
    if (!list || !youtubePlaylistId.test(list)) return null;
    return {
      provider: "YouTube",
      title: "YouTube の再生リスト",
      src: buildSrc("https://www.youtube-nocookie.com/embed/videoseries", { list }),
      size: "landscape",
    };
  }
  const match = /^\/(shorts|live|embed)\/([^/]+)\/?$/.exec(pathname);
  return buildYoutubeEmbed({ videoId: match?.[2], isShort: match?.[1] === "shorts", params });
};

const findYoutubeShortLink: FindEmbed = ({ pathname, searchParams: params }) =>
  buildYoutubeEmbed({ videoId: pathname.slice(1), params });

const findX: FindEmbed = ({ pathname }) => {
  const id =
    /^\/(?:\w{1,20}|i\/web)\/status(?:es)?\/([1-9]\d{0,19})(?:\/(?:photo|video)\/\d)?\/?$/.exec(
      pathname,
    )?.[1];
  if (!id) return null;
  const base = "https://platform.twitter.com/embed/Tweet.html";
  return {
    provider: "X",
    title: "X のポスト",
    src: buildSrc(base, { id, lang: "ja", dnt: "true", theme: "light" }),
    darkSrc: buildSrc(base, { id, lang: "ja", dnt: "true", theme: "dark" }),
    size: "x",
  };
};

const spotifyKinds: Record<string, { label: string; height: number }> = {
  track: { label: "曲", height: 152 },
  episode: { label: "エピソード", height: 152 },
  show: { label: "番組", height: 152 },
  album: { label: "アルバム", height: 352 },
  playlist: { label: "プレイリスト", height: 352 },
  artist: { label: "アーティスト", height: 352 },
};

const findSpotify: FindEmbed = ({ pathname }) => {
  const [, kind, id] =
    /^\/(?:intl-[\w-]{2,8}\/)?(track|episode|show|album|playlist|artist)\/([A-Za-z\d]{22})\/?$/.exec(
      pathname,
    ) ?? [];
  if (!id) return null;
  const { label, height } = spotifyKinds[kind];
  return {
    provider: "Spotify",
    title: `Spotify の${label}`,
    src: `https://open.spotify.com/embed/${kind}/${id}`,
    size: height,
  };
};

const appleItemId = /^\d{1,20}$/;

const findAppleMusic: FindEmbed = ({ pathname, searchParams }) => {
  const [, path, kind] =
    /^(\/[a-z]{2}\/(album|playlist|song)\/(?:[^/]+\/)?(?:\d{1,20}|pl\.[\w-]{1,64}))\/?$/.exec(
      pathname,
    ) ?? [];
  if (!path) return null;
  const trackId = searchParams.get("i");
  const isSong = kind === "song" || (kind === "album" && appleItemId.test(trackId ?? ""));
  const label = isSong ? "曲" : kind === "album" ? "アルバム" : "プレイリスト";
  return {
    provider: "Apple Music",
    title: `Apple Music の${label}`,
    src: buildSrc(`https://embed.music.apple.com${path}`, {
      i: kind === "album" && isSong ? trackId : null,
    }),
    size: isSong ? 175 : 450,
  };
};

const findApplePodcasts: FindEmbed = ({ pathname, searchParams }) => {
  const path = /^(\/[a-z]{2}\/podcast\/(?:[^/]+\/)?id\d{1,20})\/?$/.exec(pathname)?.[1];
  if (!path) return null;
  const episodeId = searchParams.get("i");
  const isEpisode = appleItemId.test(episodeId ?? "");
  return {
    provider: "Apple Podcasts",
    title: `Apple Podcasts の${isEpisode ? "エピソード" : "番組"}`,
    src: buildSrc(`https://embed.podcasts.apple.com${path}`, { i: isEpisode ? episodeId : null }),
    size: isEpisode ? 175 : 450,
  };
};

/** 利用者名の位置に来る、サイト自身のページ */
const soundcloudPages = new Set(
  "charts discover jobs messages notifications pages people search settings stations stream tags terms-of-use upload you".split(
    " ",
  ),
);
/** 曲名の位置に来る、利用者のページの見出し */
const soundcloudTabs = new Set(
  "albums comments followers following likes popular-tracks reposts sets spotlight tracks".split(
    " ",
  ),
);

const findSoundcloud: FindEmbed = ({ pathname }) => {
  const [, user, set, name] = /^\/([\w-]+)\/(sets\/)?([\w-]+)\/?$/.exec(pathname) ?? [];
  if (!user || soundcloudPages.has(user) || (!set && soundcloudTabs.has(name))) return null;
  return {
    provider: "SoundCloud",
    title: `SoundCloud の${set ? "プレイリスト" : "曲"}`,
    src: buildSrc("https://w.soundcloud.com/player/", {
      url: `https://soundcloud.com/${user}/${set ?? ""}${name}`,
      auto_play: "false",
    }),
    size: set ? 450 : 166,
  };
};

const findVimeo: FindEmbed = ({ pathname, searchParams, hash }) => {
  const [, id, pathKey] =
    /^\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{1,12})(?:\/([\da-f]{6,20}))?\/?$/.exec(
      pathname,
    ) ?? [];
  if (!id) return null;
  // 限定公開の動画は、URL に含まれる鍵を h で渡さないと再生できない
  const key = pathKey ?? searchParams.get("h");
  const start = parseSeconds(new URLSearchParams(hash.slice(1)).get("t"));
  const src = buildSrc(`https://player.vimeo.com/video/${id}`, {
    h: key && /^[\da-f]{6,20}$/.test(key) ? key : null,
    dnt: 1,
  });
  return {
    provider: "Vimeo",
    title: "Vimeo の動画",
    src: start ? `${src}#t=${start}s` : src,
    size: "landscape",
  };
};

const niconicoVideoId = /^(?:sm|nm|so)\d{1,12}$/;

function buildNiconicoEmbed({
  videoId,
  params,
}: {
  videoId: string;
  params: URLSearchParams;
}): Embed | null {
  if (!niconicoVideoId.test(videoId)) return null;
  return {
    provider: "ニコニコ動画",
    title: "ニコニコ動画の動画",
    src: buildSrc(`https://embed.nicovideo.jp/watch/${videoId}`, {
      from: parseSeconds(params.get("from")),
    }),
    size: "landscape",
  };
}

const findNiconico: FindEmbed = ({ pathname, searchParams: params }) =>
  pathname.startsWith("/watch/")
    ? buildNiconicoEmbed({ videoId: pathname.slice("/watch/".length), params })
    : null;

const findNiconicoShortLink: FindEmbed = ({ pathname, searchParams: params }) =>
  buildNiconicoEmbed({ videoId: pathname.slice(1), params });

const findTiktok: FindEmbed = ({ pathname }) => {
  const id = /^\/@[\w.]{1,32}\/(?:video|photo)\/(\d{8,20})\/?$/.exec(pathname)?.[1];
  if (!id) return null;
  return {
    provider: "TikTok",
    title: "TikTok の投稿",
    src: buildSrc(`https://www.tiktok.com/player/v1/${id}`, { music_info: 1, description: 1 }),
    size: "portrait",
  };
};

const findInstagram: FindEmbed = ({ pathname }) => {
  const [, kind, code] =
    /^\/(?:[\w.]{1,30}\/)?(p|tv|reels?)\/([\w-]{5,64})\/?$/.exec(pathname) ?? [];
  if (!code) return null;
  return {
    provider: "Instagram",
    title: "Instagram の投稿",
    src: `https://www.instagram.com/${kind.startsWith("reel") ? "reel" : "p"}/${code}/embed/captioned/`,
    size: "instagram",
  };
};

const mixcloudPages = new Set("discover genres live search select settings upload".split(" "));
const mixcloudTabs = new Set(
  "favorites followers following listens playlists posts stream uploads".split(" "),
);

const findMixcloud: FindEmbed = ({ pathname }) => {
  const [, user, name] = /^\/([\w-]+)\/([^/]+)\/?$/.exec(pathname) ?? [];
  if (!user || mixcloudPages.has(user) || mixcloudTabs.has(name)) return null;
  return {
    provider: "Mixcloud",
    title: "Mixcloud の番組",
    src: buildSrc("https://player-widget.mixcloud.com/widget/iframe/", {
      feed: `https://www.mixcloud.com/${user}/${name}/`,
      hide_cover: 1,
    }),
    size: 120,
  };
};

const embedFinders = new Map<string, FindEmbed>([
  ["youtube.com", findYoutube],
  ["www.youtube.com", findYoutube],
  ["m.youtube.com", findYoutube],
  ["music.youtube.com", findYoutube],
  ["youtu.be", findYoutubeShortLink],
  ["x.com", findX],
  ["www.x.com", findX],
  ["mobile.x.com", findX],
  ["twitter.com", findX],
  ["www.twitter.com", findX],
  ["mobile.twitter.com", findX],
  ["open.spotify.com", findSpotify],
  ["music.apple.com", findAppleMusic],
  ["podcasts.apple.com", findApplePodcasts],
  ["soundcloud.com", findSoundcloud],
  ["www.soundcloud.com", findSoundcloud],
  ["m.soundcloud.com", findSoundcloud],
  ["vimeo.com", findVimeo],
  ["www.vimeo.com", findVimeo],
  ["player.vimeo.com", findVimeo],
  ["nicovideo.jp", findNiconico],
  ["www.nicovideo.jp", findNiconico],
  ["sp.nicovideo.jp", findNiconico],
  ["nico.ms", findNiconicoShortLink],
  ["tiktok.com", findTiktok],
  ["www.tiktok.com", findTiktok],
  ["m.tiktok.com", findTiktok],
  ["instagram.com", findInstagram],
  ["www.instagram.com", findInstagram],
  ["mixcloud.com", findMixcloud],
  ["www.mixcloud.com", findMixcloud],
  ["m.mixcloud.com", findMixcloud],
]);

export function findMediaEmbed({ href }: { href: string }): Embed | null {
  const url = URL.parse(href);
  if (url?.protocol !== "https:" || url.port || url.username || url.password) return null;
  return (
    embedFinders.get(url.hostname)?.(url) ??
    findSiteEmbed(url) ??
    findNumberedSlideShare(url) ??
    findAudioEmbed(url) ??
    findCommunityEmbed(url) ??
    findDeveloperEmbed(url) ??
    findDocumentEmbed(url)
  );
}
