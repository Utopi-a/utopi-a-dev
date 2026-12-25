import { bench, describe } from "vitest";
import {
  buildTestEntry,
  buildTestWorkspace,
  testAmmoType,
} from "@/features/ammo-ledger/workspace/build-test-workspace/build-test-workspace";
import { previewLedgerEntry } from "./preview-ledger-entry";

const entries = [
  buildTestEntry({
    id: "opening",
    category: "carryover",
    occurredOn: "2016-01-01",
    quantity: 100_000,
  }),
  ...Array.from({ length: 2_000 }, (_, index) =>
    buildTestEntry({
      id: `consume-${index}`,
      category: "consume",
      occurredOn: `${2016 + Math.floor(index / 200)}-06-${String((index % 28) + 1).padStart(2, "0")}`,
      quantity: 25,
      dayOrder: index,
    }),
  ),
];
const workspace = buildTestWorkspace({ entries });

// 実行: pnpm vitest bench --run src/features/ammo-ledger/transactions/preview-ledger-entry
describe("記録2,001件の帳簿での保存前の確認", () => {
  // useLedgerEntryPreview が省く、1文字の入力ごとの計算量。
  bench("全履歴の確認1回", () => {
    previewLedgerEntry({
      workspace,
      payload: {
        inputKind: "consume",
        purpose: "shooting",
        occurredOn: "2026-10-01",
        ammoTypeId: testAmmoType.id,
        boxCount: 1,
        looseRounds: 0,
      },
      now: new Date("2026-10-13T03:00:00Z"),
    });
  });
});
