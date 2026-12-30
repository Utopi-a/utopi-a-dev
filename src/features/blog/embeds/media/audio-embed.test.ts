import { describe, expect, it } from "vitest";
import { findAudioEmbed } from "./audio-embed";

const STAND_FM = "5f7ab3a9f04555115d3a6b01";
const TIDAL_PLAYLIST = "36ea71a8-445e-41a4-82ab-6628c581535d";
const ACAST = "609e4b3069be6d6524986cee/609e55b9f69c17229c1bdcd4";
const BANDCAMP = "https://bandcamp.com/EmbeddedPlayer";
const BANDCAMP_STYLE = "size=large/tracklist=false/artwork=small/";
const DEEZER = "https://widget.deezer.com/widget/dark";

const find = (href: string) => findAudioEmbed(new URL(href));

describe("findAudioEmbed", () => {
  it.each([
    [
      "stand.fm の放送",
      `https://stand.fm/episodes/${STAND_FM}?utm_source=x`,
      `https://stand.fm/embed/episodes/${STAND_FM}`,
      230,
    ],
    [
      "Voicy の放送",
      "https://voicy.jp/channel/953391/8335835?share=1",
      "https://voicy.jp/embed/channel/953391/8335835",
      385,
    ],
    [
      "Radiotalk のトーク",
      "https://radiotalk.jp/talk/1136606",
      "https://radiotalk.jp/embed/1136606?color=white",
      176,
    ],
    [
      "LISTEN の番組",
      "https://listen.style/p/listennews",
      "https://listen.style/p/listennews/player",
      400,
    ],
    [
      "LISTEN のエピソード",
      "https://listen.style/p/naosound/ulbbibqc",
      "https://listen.style/p/naosound/ulbbibqc/player",
      178,
    ],
    [
      "Amazon Music のアルバム",
      "https://music.amazon.co.jp/albums/B01N7QXXI2?marketplaceId=A1VC38T7YXB528&musicTerritory=JP",
      "https://music.amazon.co.jp/embed/B01N7QXXI2/",
      352,
    ],
    [
      "Amazon Music の曲",
      "https://music.amazon.co.jp/albums/B01N7QXXI2?trackAsin=B00A9SD43S",
      "https://music.amazon.co.jp/embed/B00A9SD43S/",
      352,
    ],
    [
      "Amazon Music の曲",
      "https://music.amazon.com/tracks/B00A9SD43S",
      "https://music.amazon.com/embed/B00A9SD43S/",
      352,
    ],
    [
      "Deezer の曲",
      "https://www.deezer.com/track/3135556",
      `${DEEZER}/track/3135556?autoplay=false&radius=true&tracklist=false`,
      150,
    ],
    [
      "Deezer のアルバム",
      "https://www.deezer.com/en/album/302127",
      `${DEEZER}/album/302127?autoplay=false&radius=true&tracklist=true`,
      300,
    ],
    [
      "Deezer の番組",
      "https://www.deezer.com/en/show/634392",
      `${DEEZER}/show/634392?autoplay=false&radius=true&tracklist=true`,
      300,
    ],
    [
      "TIDAL の曲",
      "https://tidal.com/browse/track/77646168",
      "https://embed.tidal.com/tracks/77646168",
      120,
    ],
    [
      "TIDAL のアルバム",
      "https://tidal.com/album/77646164/u",
      "https://embed.tidal.com/albums/77646164",
      275,
    ],
    [
      "TIDAL のプレイリスト",
      `https://listen.tidal.com/playlist/${TIDAL_PLAYLIST}`,
      `https://embed.tidal.com/playlists/${TIDAL_PLAYLIST}`,
      275,
    ],
    [
      "Audiomack の曲",
      "https://audiomack.com/asakemusic/song/lonely-at-the-top",
      "https://audiomack.com/embed/song/asakemusic/lonely-at-the-top",
      252,
    ],
    [
      "Audiomack のプレイリスト",
      "https://audiomack.com/audiomack-africa/playlist/afro-hip-hop",
      "https://audiomack.com/embed/playlist/audiomack-africa/afro-hip-hop",
      352,
    ],
    [
      "Bandcamp のアルバム",
      `${BANDCAMP}/album=1626651653/size=large/bgcol=ffffff/linkcol=0687f5/transparent=true/`,
      `${BANDCAMP}/album=1626651653/${BANDCAMP_STYLE}`,
      120,
    ],
    [
      "Bandcamp の曲",
      `${BANDCAMP}/v=2/track=2430521998/size=large/tracklist=false/artwork=small/`,
      `${BANDCAMP}/track=2430521998/${BANDCAMP_STYLE}`,
      120,
    ],
    [
      "Bandcamp の曲",
      `${BANDCAMP}/album=1626651653/size=large/track=2430521998/transparent=true/`,
      `${BANDCAMP}/track=2430521998/${BANDCAMP_STYLE}`,
      120,
    ],
    [
      "Spreaker のエピソード",
      "https://www.spreaker.com/episode/news-news-radio--73675861",
      "https://widget.spreaker.com/player?episode_id=73675861&theme=light&playlist=false",
      200,
    ],
    [
      "Spreaker の番組",
      "https://www.spreaker.com/podcast/experiencia-kidzania-monterrey--5713632",
      "https://widget.spreaker.com/player?show_id=5713632&theme=light&playlist=false",
      200,
    ],
    [
      "Podbean のエピソード",
      "https://www.podbean.com/media/share/pb-2c5w5-b8ce30?utm_campaign=w_share_ep",
      "https://www.podbean.com/player-v2/?i=2c5w5-b8ce30-pb",
      150,
    ],
    [
      "Podbean のエピソード",
      "https://www.podbean.com/player-v2/?from=embed&i=2c5w5-b8ce30-pb&share=1",
      "https://www.podbean.com/player-v2/?i=2c5w5-b8ce30-pb",
      150,
    ],
    [
      "Audioboom のエピソード",
      "https://audioboom.com/posts/8999572-ap-newscast-10-p-m-est",
      "https://embeds.audioboom.com/posts/8999572/embed?v=202301",
      95,
    ],
    [
      "Transistor のエピソード",
      "https://share.transistor.fm/s/e83b42d0",
      "https://share.transistor.fm/e/e83b42d0",
      180,
    ],
    [
      "Acast のエピソード",
      `https://embed.acast.com/${ACAST}`,
      `https://embed.acast.com/${ACAST}`,
      180,
    ],
    [
      "Acast のエピソード",
      "https://play.acast.com/s/film-chat/218.tenet-irresistible",
      "https://embed.acast.com/film-chat/218.tenet-irresistible",
      180,
    ],
    [
      "Acast のエピソード",
      "https://shows.acast.com/acasttrailers/episodes/bitsockettrailer",
      "https://embed.acast.com/acasttrailers/bitsockettrailer",
      180,
    ],
  ])("%s: %s を公式の埋め込みにする", (title, href, src, size) => {
    expect(find(href)).toEqual({ provider: title.split(" の")[0], title, src, size });
  });

  it.each([
    ["偽のホスト", `https://stand.fm.example.com/episodes/${STAND_FM}`],
    ["stand.fm の下書き", "https://stand.fm/episodes/draft"],
    ["Voicy の生放送", "https://voicy.jp/channel/953391/live/123"],
    ["Voicy の放送一覧", "https://voicy.jp/channel/953391/all"],
    ["LISTEN の番組内の検索", "https://listen.style/p/naosound/search"],
    ["LISTEN の番組の RSS", "https://listen.style/p/naosound/rss"],
    ["Amazon Music のポッドキャスト", "https://music.amazon.co.jp/podcasts/B0ABCDEFGH"],
    ["Deezer のアーティスト", "https://www.deezer.com/en/artist/27"],
    ["Audiomack の利用者のページ", "https://audiomack.com/asakemusic"],
    ["Audiomack の埋め込みのパス", "https://audiomack.com/embed/playlist/audiomack-africa"],
    ["番号を含まない Bandcamp の URL", "https://artist.bandcamp.com/album/title"],
    ["番号を含まない Podbean の URL", "https://britime.podbean.com/e/barbara-1563834250"],
    ["ID が不正な Podbean の URL", "https://www.podbean.com/player-v2/?i=a%26b-pb"],
    ["Acast の番組", "https://shows.acast.com/acasttrailers"],
  ])("%s は埋め込まない", (_, href) => {
    expect(find(href)).toBeNull();
  });

  it("不正な trackAsin は使わず、アルバムを埋め込む", () => {
    expect(find("https://music.amazon.co.jp/albums/B01N7QXXI2?trackAsin=../evil")?.src).toBe(
      "https://music.amazon.co.jp/embed/B01N7QXXI2/",
    );
  });
});
