"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import type {
  ListeningNow,
  ListeningPeriod,
  ListeningRanking,
} from "@/features/music/listening-summary/listening-summary";

const NOW_REFRESH_MS = 5_000;
const RANKING_REFRESH_MS = 60_000;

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
  return {
    recent,
    nowPlaying: nowPlaying && { ...nowPlaying, clearsAt: Date.now() + nowPlaying.expiresInMs },
  };
}

export function useListeningNow() {
  const { data, error } = useSWR("/api/music?view=now", fetchListeningNow, {
    refreshInterval: NOW_REFRESH_MS,
  });

  // 停止は通知されるとは限らず、次の取得も失敗しうるので、期限が来たら手元だけで消す
  const [clearedAt, setClearedAt] = useState(0);
  const clearsAt = data?.nowPlaying?.clearsAt;
  useEffect(() => {
    if (clearsAt === undefined) return;
    const timer = setTimeout(() => setClearedAt(clearsAt), clearsAt - Date.now());
    return () => clearTimeout(timer);
  }, [clearsAt]);

  return {
    nowPlaying: data?.nowPlaying && data.nowPlaying.clearsAt > clearedAt ? data.nowPlaying : null,
    recent: data?.recent,
    isPrivate: data === null,
    hasError: error !== undefined,
  };
}

export function useListeningRanking({ period }: { period: ListeningPeriod }) {
  const { data, error } = useSWR(
    `/api/music?period=${period}`,
    (url: string) => fetchMusic<ListeningRanking>(url),
    { refreshInterval: RANKING_REFRESH_MS },
  );
  return { ranking: data, hasError: error !== undefined };
}
