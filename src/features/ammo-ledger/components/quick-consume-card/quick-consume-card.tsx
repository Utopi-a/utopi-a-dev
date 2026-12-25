"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ConsumeFormValues } from "@/features/ammo-ledger/components/consume-form/consume-form";
import { DailyConsumptionLimitNotice } from "@/features/ammo-ledger/components/daily-consumption-limit-notice/daily-consumption-limit-notice";
import { PurposeStockAfterEntry } from "@/features/ammo-ledger/components/ledger-entry-stock-preview/ledger-entry-stock-preview";
import { formatStockQuantity } from "@/features/ammo-ledger/ledger/format-ledger-quantity/format-ledger-quantity";
import { ledgerPurposeLabels } from "@/features/ammo-ledger/schema/ledger-purpose";
import { checkDailyConsumptionLimit } from "@/features/ammo-ledger/transactions/check-daily-consumption-limit/check-daily-consumption-limit";
import { formatRangeLocation } from "@/features/ammo-ledger/transactions/normalize-transaction/normalize-transaction";
import {
  type QuickConsume,
  type QuickConsumePreset,
  resolveQuickConsume,
} from "@/features/ammo-ledger/transactions/resolve-quick-consume/resolve-quick-consume";
import { useLedgerTransactionSubmit } from "@/features/ammo-ledger/transactions/use-ledger-transaction-submit/use-ledger-transaction-submit";
import type { AmmoLedgerWorkspace } from "@/features/ammo-ledger/workspace/ammo-ledger-workspace-types";
import { cn } from "@/lib/cn";
import { formatIsoDateForDisplay } from "@/lib/date/format-iso-date-for-display";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

/** 前回の射撃場での消費と同じ銃・弾・射撃場での消費を、ホームから箱数を選んで記録する。前回の条件が使えなければ何も出さない。 */
export function QuickConsumeCard({ workspace }: { workspace: AmmoLedgerWorkspace }) {
  const today = getTokyoIsoDate();
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開いたまま日付が変わったら、今日の日付で候補を作り直す
  const quickConsume = useMemo(
    () => resolveQuickConsume({ workspace, now: new Date() }),
    [workspace, today],
  );
  return quickConsume ? (
    <QuickConsumeContent workspace={workspace} quickConsume={quickConsume} />
  ) : null;
}

function QuickConsumeContent({
  workspace,
  quickConsume,
}: {
  workspace: AmmoLedgerWorkspace;
  quickConsume: QuickConsume;
}) {
  const [selectedBoxCount, setSelectedBoxCount] = useState<number | null>(null);
  const { presets, purpose, purposeStock, rangeName, rangeAddress } = quickConsume;
  const selected = presets.find(
    (preset) => preset.boxCount === selectedBoxCount && preset.error === null,
  );
  const hasUsablePreset = presets.some((preset) => preset.error === null);

  return (
    <section aria-labelledby="quick-consume-heading" className="space-y-3">
      <h2
        id="quick-consume-heading"
        className="px-1 text-xs font-medium tracking-wide text-muted-foreground"
      >
        前回の条件ですぐ消費
      </h2>
      <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
        <div className="space-y-0.5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 break-words font-medium">{quickConsume.ammoTypeName}</p>
            <p className="shrink-0 text-sm tabular-nums">
              {ledgerPurposeLabels[purpose]}の残{formatStockQuantity({ quantity: purposeStock })}
            </p>
          </div>
          <p className="text-sm text-muted-foreground">{quickConsume.gunName}</p>
          <p className="text-sm text-muted-foreground">
            {formatRangeLocation({ rangeName, rangeAddress })}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {presets.map((preset) => (
            <button
              key={preset.boxCount}
              type="button"
              aria-label={formatPresetQuantity({ preset })}
              aria-pressed={preset === selected}
              disabled={preset.error !== null}
              onClick={() => setSelectedBoxCount(preset.boxCount)}
              className={cn(
                "flex min-h-14 touch-manipulation flex-col items-center justify-center rounded-lg border tabular-nums transition-colors outline-none select-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-40",
                preset === selected
                  ? "border-primary bg-primary/15"
                  : "border-border bg-background enabled:hover:border-primary/40 enabled:active:bg-muted",
              )}
            >
              <span className="text-base font-semibold">{preset.boxCount}箱</span>
              <span className="text-xs text-muted-foreground">{preset.rounds}発</span>
            </button>
          ))}
        </div>
        {hasUsablePreset ? null : (
          <p className="text-sm text-muted-foreground">{presets[0].error}</p>
        )}
        {selected ? (
          <QuickConsumeConfirm
            workspace={workspace}
            quickConsume={quickConsume}
            preset={selected}
            onCancel={() => setSelectedBoxCount(null)}
          />
        ) : null}
      </div>
    </section>
  );
}

function formatPresetQuantity({ preset }: { preset: QuickConsumePreset }): string {
  return `${preset.boxCount}箱（${preset.rounds}発）`;
}

/** ポケットの中などの誤タップで記録しないよう、箱数を選んだ後にもう一度押して保存する。 */
function QuickConsumeConfirm({
  workspace,
  quickConsume,
  preset,
  onCancel,
}: {
  workspace: AmmoLedgerWorkspace;
  quickConsume: QuickConsume;
  preset: QuickConsumePreset;
  onCancel: () => void;
}) {
  const { submit } = useLedgerTransactionSubmit<ConsumeFormValues>({ formKey: "consume" });
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { purpose, purposeStock, rangeName, rangeAddress } = quickConsume;
  const { payload, rounds } = preset;
  const dailyUsage = useMemo(
    () =>
      checkDailyConsumptionLimit({
        entries: workspace.entries,
        occurredOn: payload.occurredOn,
        consumedAtRange: true,
        rounds,
      }),
    [workspace, payload, rounds],
  );

  async function handleConfirm() {
    setIsPending(true);
    setError(null);
    try {
      const { inputKind: _, ...restoreValues } = payload;
      const result = await submit({
        payload,
        display: { rangeName, rangeAddress },
        subject: "消費記録",
        restoreValues,
        restoreHref: "/lab/ammo-ledger/consume/new",
      });
      // 成功時は帳簿へ移動するため、二重に保存しないよう処理中のままにする。
      if (!result.ok) {
        setError(result.error);
        setIsPending(false);
      }
    } catch {
      setError("通信に失敗しました。帳簿で保存状況を確認してから、再試行してください。");
      setIsPending(false);
    }
  }

  return (
    <div className="space-y-2 border-t border-border/60 pt-3">
      <p className="text-sm tabular-nums">
        今日（{formatIsoDateForDisplay({ value: payload.occurredOn })}）の消費
      </p>
      <PurposeStockAfterEntry purpose={purpose} purposeStock={purposeStock} rounds={rounds} />
      <DailyConsumptionLimitNotice usage={dailyUsage} consumedAtRange />
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button
        type="button"
        disabled={isPending}
        onClick={handleConfirm}
        className="h-12 w-full touch-manipulation text-base tabular-nums"
      >
        {isPending ? "保存中…" : `${formatPresetQuantity({ preset })}を消費として保存`}
      </Button>
      <Button
        type="button"
        variant="ghost"
        disabled={isPending}
        onClick={onCancel}
        className="h-11 w-full touch-manipulation text-muted-foreground"
      >
        やめる
      </Button>
    </div>
  );
}
