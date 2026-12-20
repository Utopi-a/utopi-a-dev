import { describe, expect, it } from "vitest";
import { buildTestEntry } from "@/features/ammo-ledger/workspace/build-test-workspace/build-test-workspace";
import {
  checkDailyConsumptionLimit,
  findDailyConsumptionsOverLimit,
} from "./check-daily-consumption-limit";

const shootingAtRange = buildTestEntry({
  id: "shooting-1",
  category: "consume",
  occurredOn: "2026-08-01",
  quantity: 300,
  location: "テスト射撃場 千葉県",
});
const huntingAmmoAtRange = buildTestEntry({
  id: "hunting-at-range",
  category: "consume",
  purpose: "hunting",
  occurredOn: "2026-08-01",
  quantity: 75,
  location: "テスト射撃場 千葉県",
  recordedAtRange: true,
});
const huntingInField = buildTestEntry({
  id: "hunting-field",
  category: "consume",
  purpose: "hunting",
  occurredOn: "2026-08-01",
  quantity: 60,
  location: "○○村",
});
const pestControlInField = buildTestEntry({
  id: "pest-field",
  category: "consume",
  purpose: "pest_control",
  occurredOn: "2026-08-01",
  quantity: 30,
  location: "メッシュ 5339-45",
});

describe("checkDailyConsumptionLimit", () => {
  it("射撃場での消費は用途をまたいで合計し、ちょうど400個なら上限内とする", () => {
    const usage = checkDailyConsumptionLimit({
      entries: [shootingAtRange, huntingAmmoAtRange, huntingInField],
      occurredOn: "2026-08-01",
      consumedAtRange: true,
      rounds: 25,
    });

    expect(usage).toEqual({ limit: 400, consumedRounds: 375, roundsAfterEntry: 400 });
  });

  it("射撃場での消費が1日400個を超えると上限超えになる", () => {
    const usage = checkDailyConsumptionLimit({
      entries: [shootingAtRange, huntingAmmoAtRange],
      occurredOn: "2026-08-01",
      consumedAtRange: true,
      rounds: 26,
    });

    expect(usage.roundsAfterEntry).toBeGreaterThan(usage.limit);
  });

  it("狩猟・駆除場所での消費は用途をまたいで1日100個までとし、射撃場での消費は数えない", () => {
    const usage = checkDailyConsumptionLimit({
      entries: [shootingAtRange, huntingAmmoAtRange, huntingInField, pestControlInField],
      occurredOn: "2026-08-01",
      consumedAtRange: false,
      rounds: 11,
    });

    expect(usage).toEqual({ limit: 100, consumedRounds: 90, roundsAfterEntry: 101 });
  });

  it("編集中の記録は数え直し、別の日や消費以外の記録は数えない", () => {
    const usage = checkDailyConsumptionLimit({
      entries: [
        shootingAtRange,
        buildTestEntry({
          id: "other-day",
          category: "consume",
          occurredOn: "2026-08-02",
          quantity: 200,
        }),
        buildTestEntry({
          id: "acquire",
          category: "acquire",
          occurredOn: "2026-08-01",
          quantity: 500,
        }),
      ],
      occurredOn: "2026-08-01",
      consumedAtRange: true,
      rounds: 350,
      excludedEntryId: "shooting-1",
    });

    expect(usage).toEqual({ limit: 400, consumedRounds: 0, roundsAfterEntry: 350 });
  });

  it("射撃場を選んで記録した消費は、射撃場の改名後も場所の書き方によらず射撃場での消費として数える", () => {
    const usage = checkDailyConsumptionLimit({
      entries: [
        buildTestEntry({
          id: "s",
          category: "consume",
          occurredOn: "2026-08-01",
          quantity: 100,
          location: "名前の変わった射撃場",
        }),
        buildTestEntry({
          id: "h",
          category: "consume",
          purpose: "hunting",
          occurredOn: "2026-08-01",
          quantity: 200,
          location: "改名前の射撃場 旧住所",
          recordedAtRange: true,
        }),
      ],
      occurredOn: "2026-08-01",
      consumedAtRange: true,
      rounds: 101,
    });

    expect(usage).toEqual({ limit: 400, consumedRounds: 300, roundsAfterEntry: 401 });
  });

  it("射撃場の記録がない狩猟用・駆除用の消費（射撃場の削除後や取引のない行）は、場所が射撃場名でも狩猟・駆除での消費として数える", () => {
    const usage = checkDailyConsumptionLimit({
      entries: [
        buildTestEntry({
          id: "deleted-range",
          category: "consume",
          purpose: "pest_control",
          occurredOn: "2026-08-01",
          quantity: 40,
          location: "テスト射撃場 千葉県",
          recordedAtRange: false,
        }),
        buildTestEntry({
          id: "imported",
          category: "consume",
          purpose: "hunting",
          occurredOn: "2026-08-01",
          quantity: 30,
          location: "テスト射撃場 千葉県",
          transactionId: null,
          recordedAtRange: false,
        }),
      ],
      occurredOn: "2026-08-01",
      consumedAtRange: false,
      rounds: 31,
    });

    expect(usage).toEqual({ limit: 100, consumedRounds: 70, roundsAfterEntry: 101 });
  });
});

describe("findDailyConsumptionsOverLimit", () => {
  it("まとめて入力する消費を日付と区分ごとに既存の消費と合算し、上限を超える組だけを返す", () => {
    const overLimits = findDailyConsumptionsOverLimit({
      entries: [shootingAtRange, huntingInField],
      consumptions: [
        { occurredOn: "2026-08-01", consumedAtRange: true, rounds: 50 },
        { occurredOn: "2026-08-01", consumedAtRange: true, rounds: 51 },
        { occurredOn: "2026-08-01", consumedAtRange: false, rounds: 40 },
        { occurredOn: "2026-08-02", consumedAtRange: false, rounds: 60 },
        { occurredOn: "2026-08-02", consumedAtRange: false, rounds: 41 },
        { occurredOn: "2026-08-03", consumedAtRange: true, rounds: 200 },
        { occurredOn: "2026-08-03", consumedAtRange: true, rounds: 200 },
      ],
    });

    expect(overLimits).toEqual([
      {
        occurredOn: "2026-08-01",
        consumedAtRange: true,
        limit: 400,
        consumedRounds: 300,
        roundsAfterEntry: 401,
      },
      {
        occurredOn: "2026-08-02",
        consumedAtRange: false,
        limit: 100,
        consumedRounds: 0,
        roundsAfterEntry: 101,
      },
    ]);
  });
});
