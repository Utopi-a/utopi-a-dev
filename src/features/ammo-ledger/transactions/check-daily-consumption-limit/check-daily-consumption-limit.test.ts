import { describe, expect, it } from "vitest";
import { buildTestEntry } from "@/features/ammo-ledger/workspace/build-test-workspace/build-test-workspace";
import { checkDailyConsumptionLimit } from "./check-daily-consumption-limit";

const rangeLocations = ["テスト射撃場 千葉県"];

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
      rangeLocations,
    });

    expect(usage).toEqual({ limit: 400, consumedRounds: 375, roundsAfterEntry: 400 });
  });

  it("射撃場での消費が1日400個を超えると上限超えになる", () => {
    const usage = checkDailyConsumptionLimit({
      entries: [shootingAtRange, huntingAmmoAtRange],
      occurredOn: "2026-08-01",
      consumedAtRange: true,
      rounds: 26,
      rangeLocations,
    });

    expect(usage.roundsAfterEntry).toBeGreaterThan(usage.limit);
  });

  it("狩猟・駆除場所での消費は用途をまたいで1日100個までとし、射撃場での消費は数えない", () => {
    const usage = checkDailyConsumptionLimit({
      entries: [shootingAtRange, huntingAmmoAtRange, huntingInField, pestControlInField],
      occurredOn: "2026-08-01",
      consumedAtRange: false,
      rounds: 11,
      rangeLocations,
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
      rangeLocations,
      excludedEntryId: "shooting-1",
    });

    expect(usage).toEqual({ limit: 400, consumedRounds: 0, roundsAfterEntry: 350 });
  });

  it("射撃用の消費は場所の書き方によらず射撃場での消費として数える", () => {
    const usage = checkDailyConsumptionLimit({
      entries: [
        buildTestEntry({
          id: "s",
          category: "consume",
          occurredOn: "2026-08-01",
          quantity: 100,
          location: "名前の変わった射撃場",
        }),
      ],
      occurredOn: "2026-08-01",
      consumedAtRange: true,
      rounds: 1,
      rangeLocations,
    });

    expect(usage.consumedRounds).toBe(100);
  });
});
