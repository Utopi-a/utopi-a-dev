export const listeningPeriods = [
  { id: "7d", label: "7日", days: 7 },
  { id: "30d", label: "30日", days: 30 },
  { id: "all", label: "全期間", days: null },
] as const;

export type ListeningPeriod = (typeof listeningPeriods)[number]["id"];

export type Track = {
  title: string;
  artist: string;
  artworkUrl?: string | null;
  /** artworkUrl が Apple の画像のときだけ付く、同じ曲の購入リンク */
  itunesUrl?: string;
  /** 同じ曲と確かめた動画。特定できなければキーごと省く */
  video?: { provider: "youtube" | "niconico"; id: string };
  /** 無ければ通常の曲か不明、null は曲名からカバーとだけ分かり原曲は不明 */
  cover?: { originalTitle: string; originalArtist: string } | null;
};

/** 端末から届いた再生状態。positionMs は応答した時点の位置に進めてある */
export type Playback = {
  positionMs: number | null;
  durationMs: number | null;
  speed: number;
};

/*
 * 誰でも読める応答の形。再生アプリ・端末・正確な時刻は生活の様子が分かるので、ここに足さない
 */

export type ListeningNow = {
  /** 見る側の時計のずれに左右されないよう、期限は残り時間で渡す */
  nowPlaying: (Track & { expiresInMs: number; playback?: Playback }) | null;
  /** listenedOn は日本時間の日付（YYYY-MM-DD） */
  recent: (Track & { listenedOn: string })[];
};

export type ListeningRanking = {
  topTracks: (Track & { count: number })[];
  /** 原曲とカバーを合わせた順位。曲の情報は、期間内で最後に聴いた録音のもの */
  topWorks: (Track & { count: number; recordingCount: number })[];
  topArtists: { artist: string; count: number }[];
};
