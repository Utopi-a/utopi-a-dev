import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

const DAY_MS = 24 * 60 * 60 * 1000;

/** 今日を含む直近 days 日の始まり（日本時間の 0 時）。 */
export function computePeriodStart({ now, days }: { now: Date; days: number }) {
  const today = new Date(`${getTokyoIsoDate({ now })}T00:00:00+09:00`);
  return new Date(today.getTime() - (days - 1) * DAY_MS);
}
