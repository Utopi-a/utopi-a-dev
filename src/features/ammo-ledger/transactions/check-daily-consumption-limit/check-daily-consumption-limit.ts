type ConsumeEntry = {
  id: string;
  purpose: string;
  category: string;
  occurredOn: string;
  quantity: number;
  location: string | null;
};

export type DailyConsumptionUsage = {
  /** この記録を除いた、同じ日・同じ区分の消費数 */
  consumedRounds: number;
  /** この記録を足した後の数 */
  roundsAfterEntry: number;
  limit: number;
};

// 猟銃用火薬類等府令12条: 消費許可なしで消費できるのは、射的練習は1日400個、鳥獣の捕獲・駆除は1日100個まで（実包・空包合計）。
// 上限は人ごとの1日の消費に掛かるため、帳簿の用途（射撃用・狩猟用・有害鳥獣駆除用）をまたいで合計する。
const rangeConsumptionDailyLimit = 400;
const fieldConsumptionDailyLimit = 100;

/**
 * 同じ日の消費を、射撃場での消費（射的練習）と狩猟・駆除場所での消費に分けて合計し、府令12条の上限と比べる。
 * 帳簿行は射撃場の ID を持たないため、狩猟用・駆除用の消費は場所の文字列が登録済みの射撃場と一致するかで分ける。
 */
export function checkDailyConsumptionLimit({
  entries,
  occurredOn,
  consumedAtRange,
  rounds,
  rangeLocations,
  excludedEntryId,
}: {
  entries: ConsumeEntry[];
  occurredOn: string;
  consumedAtRange: boolean;
  rounds: number;
  /** 登録済みの射撃場の、帳簿に載る場所の書き方（名称、または名称と住所） */
  rangeLocations: string[];
  excludedEntryId?: string;
}): DailyConsumptionUsage {
  const rangeLocationSet = new Set(rangeLocations);
  const isAtRange = (entry: ConsumeEntry) =>
    entry.purpose === "shooting" ||
    (entry.location !== null && rangeLocationSet.has(entry.location));

  const consumedRounds = entries
    .filter(
      (entry) =>
        entry.id !== excludedEntryId &&
        entry.category === "consume" &&
        entry.occurredOn === occurredOn &&
        isAtRange(entry) === consumedAtRange,
    )
    .reduce((sum, entry) => sum + entry.quantity, 0);

  return {
    consumedRounds,
    roundsAfterEntry: consumedRounds + rounds,
    limit: consumedAtRange ? rangeConsumptionDailyLimit : fieldConsumptionDailyLimit,
  };
}
