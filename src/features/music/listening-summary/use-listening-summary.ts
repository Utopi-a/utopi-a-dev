"use client";

import { useEffect, useRef, useState } from "react";
import useSWR, { useSWRConfig } from "swr";
import type {
  ListeningNow,
  ListeningPeriod,
  ListeningRanking,
} from "@/features/music/listening-summary/listening-summary";

const ACTIVE_REFRESH_MS = 5_000;
const IDLE_REFRESH_MS = 15_000;
const RANKING_REFRESH_MS = 5 * 60_000;
const RANKING_URL = "/api/music?view=ranking";
const POSITION_TICK_MS = 1_000;

async function fetchMusic<T>(url: string) {
  const response = await fetch(url);
  // 公開停止は一時的な通信障害と区別し、SWR に残る前回の表示も取り下げる
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Failed to load music: ${response.status}`);
  return (await response.json()) as T;
}

async function fetchListeningNow(url: string) {
  const data = await fetchMusic<ListeningNow>(url);
  if (data === null) return null;
  const { nowPlaying, recent } = data;
  // 端末の時計は途中で直されうるので、期限も再生位置も performance.now() の経過時間で測る
  const receivedAt = performance.now();
  return {
    recent,
    nowPlaying: nowPlaying && {
      ...nowPlaying,
      receivedAt,
      clearsAt: receivedAt + nowPlaying.expiresInMs,
    },
  };
}

type ListeningNowData = Awaited<ReturnType<typeof fetchListeningNow>>;

function useListeningNow({
  view,
  ...callbacks
}: {
  view: "home" | "now";
  onSuccess?: (data: ListeningNowData) => void;
  onError?: () => void;
}) {
  const [refreshInterval, setRefreshInterval] = useState(IDLE_REFRESH_MS);
  const { data, error } = useSWR(`/api/music?view=${view}`, fetchListeningNow, {
    ...callbacks,
    refreshInterval,
  });

  // 関数で渡すと次の取得まで間隔が変わらず、タブ復帰で再生に気づいても待たされるので、値で渡す
  const nextRefreshInterval = data?.nowPlaying ? ACTIVE_REFRESH_MS : IDLE_REFRESH_MS;
  if (refreshInterval !== nextRefreshInterval) setRefreshInterval(nextRefreshInterval);

  // 停止は通知されるとは限らず、次の取得も失敗しうるので、期限が来たら手元だけで消す
  const [clearedAt, setClearedAt] = useState(0);
  const clearsAt = data?.nowPlaying?.clearsAt;
  useEffect(() => {
    if (clearsAt === undefined) return;
    const timer = setTimeout(() => setClearedAt(clearsAt), clearsAt - performance.now());
    return () => clearTimeout(timer);
  }, [clearsAt]);

  return {
    nowPlaying: data?.nowPlaying && data.nowPlaying.clearsAt > clearedAt ? data.nowPlaying : null,
    recent: data?.recent,
    isPrivate: data === null,
    hasError: error !== undefined,
  };
}

export type LivePlayback = NonNullable<NonNullable<ListeningNow["nowPlaying"]>["playback"]> & {
  receivedAt: number;
};

/** 次の取得を待たずに、受け取った位置から手元で進める */
export function usePlaybackPosition({
  positionMs,
  durationMs,
  speed,
  receivedAt,
}: LivePlayback): number | null {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), POSITION_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  if (positionMs === null) return null;
  const position = positionMs + Math.max(0, now - receivedAt) * speed;
  return durationMs === null ? position : Math.min(position, durationMs);
}

export function useHomeListening() {
  return useListeningNow({ view: "home" });
}

function buildRecentKey({ recent }: Pick<ListeningNow, "recent">) {
  return JSON.stringify(recent.map(({ title, artist, listenedOn }) => [title, artist, listenedOn]));
}

function isPageActive() {
  return document.visibilityState !== "hidden" && navigator.onLine;
}

/** 順位は集計が重いので、最近の記録が変わったときと画面に戻ったときにだけ、定期取得を待たずに取り直す */
export function useMusicListening({ period }: { period: ListeningPeriod }) {
  const { mutate } = useSWRConfig();
  // undefined は初回の応答待ち、null は順位と見比べられる記録がない状態
  const rankedRecentKey = useRef<string | null>(undefined);

  const hasResumed = useRef(false);
  useEffect(() => {
    const markResumed = () => {
      if (isPageActive()) hasResumed.current = true;
    };
    document.addEventListener("visibilitychange", markResumed);
    window.addEventListener("online", markResumed);
    return () => {
      document.removeEventListener("visibilitychange", markResumed);
      window.removeEventListener("online", markResumed);
    };
  }, []);

  const refreshRankings = () => {
    hasResumed.current = false;
    // 表示していない期間も対象にし、記録が変わる前に始めた取得を使い回させない
    void mutate((key) => typeof key === "string" && key.startsWith(RANKING_URL));
  };

  const { isPrivate, hasError, ...now } = useListeningNow({
    view: "now",
    onSuccess: (data) => {
      const previousKey = rankedRecentKey.current;
      const recentKey = data && buildRecentKey(data);
      rankedRecentKey.current = recentKey;
      if (recentKey === null) return;

      const isChanged = previousKey !== undefined && previousKey !== recentKey;
      if (isChanged || hasResumed.current || ranking === null) refreshRankings();
    },
    onError: () => {
      rankedRecentKey.current ??= null;
      if (hasResumed.current) refreshRankings();
    },
  });
  const { data: ranking, error: rankingError } = useSWR(
    `${RANKING_URL}&period=${period}`,
    (url: string) => fetchMusic<ListeningRanking>(url),
    {
      refreshInterval: RANKING_REFRESH_MS,
      // 復帰と同時に始めると、記録の変化が分かった時点で取り直しになるので、now の応答を待って取得する
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      // 上の 2 つを切ると、SWR は隠れている間や圏外の間も再試行を続ける
      shouldRetryOnError: isPageActive,
    },
  );

  return {
    ...now,
    ranking,
    isPrivate: isPrivate || ranking === null,
    hasNowError: hasError,
    hasRankingError: rankingError !== undefined,
  };
}
