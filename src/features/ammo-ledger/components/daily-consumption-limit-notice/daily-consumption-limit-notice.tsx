import type { DailyConsumptionUsage } from "@/features/ammo-ledger/transactions/check-daily-consumption-limit/check-daily-consumption-limit";

/** 消費許可なしで消費できる1日の数を超えるときだけ出す。保存は止めない。 */
export function DailyConsumptionLimitNotice({
  usage,
  consumedAtRange,
}: {
  usage: DailyConsumptionUsage;
  consumedAtRange: boolean;
}) {
  if (usage.roundsAfterEntry <= usage.limit) {
    return null;
  }
  return (
    <p className="mt-1 text-xs font-medium tabular-nums text-amber-700 dark:text-amber-300">
      {`消費許可なしで消費できるのは、${consumedAtRange ? "射撃場での射的練習" : "狩猟・駆除"}で1日${usage.limit}個までです（この日 ${usage.consumedRounds}個 → 記録後 ${usage.roundsAfterEntry}個）`}
    </p>
  );
}
