import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LedgerTransactionPayload } from "@/features/ammo-ledger/transactions/prepare-optimistic-ledger-entry/prepare-optimistic-ledger-entry";
import { previewLedgerEntry } from "@/features/ammo-ledger/transactions/preview-ledger-entry/preview-ledger-entry";
import { AmmoLedgerSwrProvider } from "@/features/ammo-ledger/workspace/ammo-ledger-swr-provider/ammo-ledger-swr-provider";
import {
  buildTestEntry,
  buildTestWorkspace,
  testAmmoType,
} from "@/features/ammo-ledger/workspace/build-test-workspace/build-test-workspace";
import { useLedgerEntryPreview } from "./ledger-entry-stock-preview";

vi.mock(
  "@/features/ammo-ledger/transactions/preview-ledger-entry/preview-ledger-entry",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("@/features/ammo-ledger/transactions/preview-ledger-entry/preview-ledger-entry")
      >();
    return { ...original, previewLedgerEntry: vi.fn(original.previewLedgerEntry) };
  },
);

const initialWorkspace = {
  ownerName: "架空 太郎",
  workspace: buildTestWorkspace({
    entries: [
      buildTestEntry({
        id: "opening",
        category: "carryover",
        occurredOn: "2026-01-01",
        quantity: 100,
      }),
    ],
  }),
};

function wrapper({ children }: { children: ReactNode }) {
  return (
    <AmmoLedgerSwrProvider initialWorkspace={initialWorkspace}>{children}</AmmoLedgerSwrProvider>
  );
}

const payload: LedgerTransactionPayload = {
  inputKind: "consume",
  purpose: "shooting",
  occurredOn: "2026-10-13",
  ammoTypeId: testAmmoType.id,
  boxCount: 1,
  looseRounds: 0,
};

function renderPreview() {
  return renderHook(
    (next: LedgerTransactionPayload | null) => useLedgerEntryPreview({ payload: next }),
    { wrapper, initialProps: payload as LedgerTransactionPayload | null },
  );
}

describe("useLedgerEntryPreview", () => {
  beforeEach(() => {
    vi.mocked(previewLedgerEntry).mockClear();
    vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => {}));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-13T03:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("メモ・摘要・場所を20文字入力しても、全履歴の確認をやり直さない", () => {
    const { rerender } = renderPreview();
    expect(previewLedgerEntry).toHaveBeenCalledTimes(1);

    for (let length = 1; length <= 20; length += 1) {
      const text = "あ".repeat(length);
      rerender({ ...payload, memo: text, ledgerNote: text, location: text });
    }

    expect(previewLedgerEntry).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Partial<LedgerTransactionPayload>, string]>([
    ["数量", { boxCount: 5 }, "不足"],
    ["大箱", { outerBoxCount: 1 }, "不足"],
    ["バラ", { looseRounds: 76 }, "不足"],
    ["用途", { purpose: "hunting" }, "不足"],
    ["日付", { occurredOn: "2026-10-14" }, "未来の日付"],
    ["弾", { ammoTypeId: "deleted" }, "弾種が見つかりません"],
  ])("%s を変えると、保存できない理由を計算し直す", (_, change, reason) => {
    const { result, rerender } = renderPreview();
    expect(result.current).toMatchObject({ purposeStock: 100, error: null });

    rerender({ ...payload, ...change });

    expect(result.current?.error).toContain(reason);
  });

  it("開いたまま日付が変わったら、未来日の判定を今日の日付でやり直す", () => {
    const tomorrow = { ...payload, occurredOn: "2026-10-14" };
    const { result, rerender } = renderPreview();
    rerender(tomorrow);
    expect(result.current?.error).toContain("未来の日付");

    vi.setSystemTime(new Date("2026-10-13T15:00:00Z"));
    rerender({ ...tomorrow });

    expect(result.current?.error).toBeNull();
  });

  it("弾を選ぶまでは確認しない", () => {
    const { result, rerender } = renderPreview();

    rerender(null);

    expect(result.current).toBeNull();
  });
});
