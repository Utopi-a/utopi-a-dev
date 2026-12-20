type ConsumeEntry = {
  id: string;
  purpose: string;
  category: string;
  occurredOn: string;
  quantity: number;
  recordedAtRange: boolean;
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
 */
export function checkDailyConsumptionLimit({
  entries,
  occurredOn,
  consumedAtRange,
  rounds,
  excludedEntryId,
}: {
  entries: ConsumeEntry[];
  occurredOn: string;
  consumedAtRange: boolean;
  rounds: number;
  excludedEntryId?: string;
}): DailyConsumptionUsage {
  // 射撃用の消費は射撃場でしか記録できない。狩猟用・駆除用は射撃場を選んで記録した行だけを射撃場での消費とし、
  // 射撃場の削除で range_id が消えた行や、取引が残っていない行は、どこで消費したか分からないため狩猟・駆除での消費に数える。
  // 警告は保存を止めないので、判定できない行は上限の厳しい側（100個）に寄せて警告の出し漏れを防ぐ。
  const isAtRange = (entry: ConsumeEntry) => entry.purpose === "shooting" || entry.recordedAtRange;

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

export type DailyConsumptionOverLimit = DailyConsumptionUsage & {
  occurredOn: string;
  consumedAtRange: boolean;
};

/**
 * まとめて入力する消費を日付と区分（射撃場・狩猟駆除）ごとに合計し、既存の消費と合わせて府令12条の上限を超える組を日付順に返す。
 */
export function findDailyConsumptionsOverLimit({
  entries,
  consumptions,
}: {
  entries: ConsumeEntry[];
  consumptions: { occurredOn: string; consumedAtRange: boolean; rounds: number }[];
}): DailyConsumptionOverLimit[] {
  const roundsByGroup = new Map<
    string,
    { occurredOn: string; consumedAtRange: boolean; rounds: number }
  >();
  for (const { occurredOn, consumedAtRange, rounds } of consumptions) {
    const key = `${occurredOn}:${consumedAtRange}`;
    const group = roundsByGroup.get(key) ?? { occurredOn, consumedAtRange, rounds: 0 };
    roundsByGroup.set(key, { ...group, rounds: group.rounds + rounds });
  }

  return [...roundsByGroup.values()]
    .map(({ occurredOn, consumedAtRange, rounds }) => ({
      occurredOn,
      consumedAtRange,
      ...checkDailyConsumptionLimit({ entries, occurredOn, consumedAtRange, rounds }),
    }))
    .filter((usage) => usage.roundsAfterEntry > usage.limit)
    .sort(
      (a, b) =>
        a.occurredOn.localeCompare(b.occurredOn) ||
        Number(b.consumedAtRange) - Number(a.consumedAtRange),
    );
}
