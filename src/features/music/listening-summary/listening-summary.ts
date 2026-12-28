export const listeningPeriods = [
  { id: "7d", label: "7日", days: 7 },
  { id: "30d", label: "30日", days: 30 },
  { id: "all", label: "全期間", days: null },
] as const;

export type ListeningPeriod = (typeof listeningPeriods)[number]["id"];

export type Track = { title: string; artist: string; artworkUrl?: string | null };

/*
 * 誰でも読める応答の形。再生アプリ・端末・正確な時刻は生活の様子が分かるので、ここに足さない
 */

export type ListeningNow = {
  /** 見る側の時計のずれに左右されないよう、期限は残り時間で渡す */
  nowPlaying: (Track & { expiresInMs: number }) | null;
  /** listenedOn は日本時間の日付（YYYY-MM-DD） */
  recent: (Track & { listenedOn: string })[];
};

export type ListeningRanking = {
  topTracks: (Track & { count: number })[];
  topArtists: { artist: string; count: number }[];
};
