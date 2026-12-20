"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ammoGun, ammoType } from "@/db/schema/ammo-ledger";
import { inflowCounterpartyInputKinds } from "@/features/ammo-ledger/catalog/schema/recent-counterparty-input-kinds";
import { useMasterPickerData } from "@/features/ammo-ledger/catalog/use-master-picker-data/use-master-picker-data";
import { BulkEntryRowCard } from "@/features/ammo-ledger/components/bulk-entry-form/bulk-entry-row-card";
import {
  type BulkEntryCopyField,
  type BulkEntryRowCarryOver,
  type BulkEntryRowKind,
  type BulkEntryRowState,
  buildBulkEntryPayload,
  computeBulkEntryRounds,
  copyBulkEntryField,
  createBulkEntryRow,
  duplicateBulkEntryRow,
  hasBulkEntryPackaging,
} from "@/features/ammo-ledger/components/bulk-entry-form/bulk-entry-row-state";
import { moveBulkEntryRow } from "@/features/ammo-ledger/components/bulk-entry-form/move-bulk-entry-row/move-bulk-entry-row";
import { LedgerEntrySubmitBar } from "@/features/ammo-ledger/components/ledger-entry-submit-bar/ledger-entry-submit-bar";
import { showAmmoLedgerToast } from "@/features/ammo-ledger/feedback/show-ammo-ledger-toast/show-ammo-ledger-toast";
import { useAmmoLedgerMutationNavigation } from "@/features/ammo-ledger/navigation/use-ammo-ledger-mutation-navigation/use-ammo-ledger-mutation-navigation";
import { manualCounterpartyId } from "@/features/ammo-ledger/schema/manual-counterparty-id";
import { findDailyConsumptionsOverLimit } from "@/features/ammo-ledger/transactions/check-daily-consumption-limit/check-daily-consumption-limit";
import { createBulkTransactionsAction } from "@/features/ammo-ledger/transactions/create-bulk-transactions/create-bulk-transactions-action";
import { useAmmoLedgerWorkspace } from "@/features/ammo-ledger/workspace/use-ammo-ledger-workspace/use-ammo-ledger-workspace";
import { formatIsoDateForDisplay } from "@/lib/date/format-iso-date-for-display";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

type BulkEntryFormProps = {
  guns: (typeof ammoGun.$inferSelect)[];
  ammoTypes: (typeof ammoType.$inferSelect)[];
  stockByAmmoTypeId: Record<string, number>;
  /** 最初の行の銃・弾・用途（前回の消費と同じ） */
  firstRowCarryOver?: BulkEntryRowCarryOver;
};

export function BulkEntryForm({
  guns,
  ammoTypes,
  stockByAmmoTypeId,
  firstRowCarryOver,
}: BulkEntryFormProps) {
  const navigateAfterMutation = useAmmoLedgerMutationNavigation();
  const today = getTokyoIsoDate();
  const {
    pickerData: counterpartyPickerData,
    error: counterpartyPickerError,
    retry: retryCounterpartyPicker,
  } = useMasterPickerData({
    catalogKind: "gun_shop",
    includeRangeCatalog: true,
    recentInputKinds: inflowCounterpartyInputKinds,
    enabled: true,
  });

  const [defaultCounterpartyId, setDefaultCounterpartyId] = useState(manualCounterpartyId);
  const [rows, setRows] = useState<BulkEntryRowState[]>([]);
  const rowsInitialized = useRef(false);

  useEffect(() => {
    // 一覧の取得に失敗しても入力を始められるよう、相手方は手入力を既定にして行を作る。
    if (!counterpartyPickerData && !counterpartyPickerError) {
      return;
    }

    const nextDefaultCounterpartyId =
      counterpartyPickerData?.recent[0]?.id ??
      counterpartyPickerData?.registered[0]?.id ??
      manualCounterpartyId;
    setDefaultCounterpartyId(nextDefaultCounterpartyId);

    if (!rowsInitialized.current) {
      setRows([
        createBulkEntryRow({
          inputKind: "consume",
          occurredOn: today,
          defaultCounterpartyId: nextDefaultCounterpartyId,
          carryOver: firstRowCarryOver,
        }),
      ]);
      rowsInitialized.current = true;
    }
  }, [counterpartyPickerData, counterpartyPickerError, today, firstRowCarryOver]);

  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const activeRowCount = useMemo(
    () => rows.filter((row) => hasBulkEntryPackaging({ row })).length,
    [rows],
  );

  const totalRounds = useMemo(
    () => rows.reduce((total, row) => total + computeBulkEntryRounds({ row, ammoTypes }), 0),
    [rows, ammoTypes],
  );

  const { workspace } = useAmmoLedgerWorkspace();
  const dailyConsumptionsOverLimit = useMemo(
    () =>
      workspace
        ? findDailyConsumptionsOverLimit({
            entries: workspace.entries,
            consumptions: rows
              .filter((row) => row.inputKind === "consume")
              .map((row) => ({
                occurredOn: row.occurredOn,
                consumedAtRange: row.purpose === "shooting" || row.locationInputKind === "range",
                rounds: computeBulkEntryRounds({ row, ammoTypes }),
              })),
          })
        : [],
    [workspace, rows, ammoTypes],
  );

  function updateRow({ clientId, nextRow }: { clientId: string; nextRow: BulkEntryRowState }) {
    setRows((current) => current.map((row) => (row.clientId === clientId ? nextRow : row)));
  }

  function addRow({ inputKind }: { inputKind: BulkEntryRowKind }) {
    const previousRow = rows.at(-1);
    setRows((current) => [
      ...current,
      createBulkEntryRow({
        inputKind,
        occurredOn: previousRow?.occurredOn ?? today,
        defaultCounterpartyId,
        carryOver: previousRow ?? firstRowCarryOver,
      }),
    ]);
  }

  function removeRow({ clientId }: { clientId: string }) {
    setRows((current) => current.filter((row) => row.clientId !== clientId));
  }

  function copyFieldFromAbove({
    rowIndex,
    field,
  }: {
    rowIndex: number;
    field: BulkEntryCopyField;
  }) {
    const source = rows[rowIndex - 1];
    const target = rows[rowIndex];
    if (!source || !target) {
      return;
    }

    updateRow({
      clientId: target.clientId,
      nextRow: copyBulkEntryField({ source, target, field }),
    });
  }

  function duplicateRowFromAbove({ rowIndex }: { rowIndex: number }) {
    const source = rows[rowIndex - 1];
    const target = rows[rowIndex];
    if (!source || !target) {
      return;
    }

    updateRow({
      clientId: target.clientId,
      nextRow: {
        ...duplicateBulkEntryRow({ source }),
        clientId: target.clientId,
      },
    });
  }

  function moveRow({ fromIndex, toIndex }: { fromIndex: number; toIndex: number }) {
    setRows((current) => moveBulkEntryRow({ rows: current, fromIndex, toIndex }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setIsPending(true);
    setError(null);

    try {
      const entries = rows
        .map((row) => buildBulkEntryPayload({ row }))
        .filter((entry) => entry !== null);

      if (entries.length === 0) {
        setError("1件以上の記録に数量を入力してください");

        return;
      }

      const result = await createBulkTransactionsAction({ entries });

      if (result.ok) {
        showAmmoLedgerToast({
          action: "created",
          subject: `記録 ${result.createdCount}件`,
        });
        navigateAfterMutation({ href: result.redirectPath });
        return;
      }

      setError(result.error);
    } catch {
      setError("通信に失敗しました。帳簿で保存状況を確認してから、再試行してください。");
    } finally {
      setIsPending(false);
    }
  }

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">読み込み中…</p>;
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      {counterpartyPickerError && !counterpartyPickerData ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm"
        >
          <p className="flex-1">
            購入先の一覧を取得できなかったため、譲受の相手方は手入力になります。
          </p>
          <Button type="button" variant="outline" size="sm" onClick={retryCounterpartyPicker}>
            再試行
          </Button>
        </div>
      ) : null}
      <div className="space-y-4">
        {rows.map((row, rowIndex) => (
          <BulkEntryRowCard
            key={row.clientId}
            row={row}
            rowIndex={rowIndex}
            guns={guns}
            ammoTypes={ammoTypes}
            stockByAmmoTypeId={stockByAmmoTypeId}
            canRemove={rows.length > 1}
            canMoveUp={rowIndex > 0}
            canMoveDown={rowIndex < rows.length - 1}
            onRowChange={({ nextRow }) => updateRow({ clientId: row.clientId, nextRow })}
            onCopyField={({ field }) => copyFieldFromAbove({ rowIndex, field })}
            onDuplicateRow={() => duplicateRowFromAbove({ rowIndex })}
            onMoveUp={() => moveRow({ fromIndex: rowIndex, toIndex: rowIndex - 1 })}
            onMoveDown={() => moveRow({ fromIndex: rowIndex, toIndex: rowIndex + 1 })}
            onRemove={() => removeRow({ clientId: row.clientId })}
          />
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => addRow({ inputKind: "consume" })}>
          + 消費を追加
        </Button>
        <Button type="button" variant="outline" onClick={() => addRow({ inputKind: "acquire" })}>
          + 譲り受けを追加
        </Button>
      </div>

      <div className="rounded-lg border border-border/70 bg-muted/30 px-4 py-3 text-sm">
        <p className="text-muted-foreground">保存対象</p>
        <p className="text-lg font-semibold">
          {activeRowCount}件 · 合計 {totalRounds}発
        </p>
        {dailyConsumptionsOverLimit.map((usage) => (
          <p
            key={`${usage.occurredOn}:${usage.consumedAtRange}`}
            className="mt-1 text-xs font-medium tabular-nums text-amber-700 dark:text-amber-300"
          >
            {`消費許可なしで消費できるのは、${usage.consumedAtRange ? "射撃場での射的練習" : "狩猟・駆除"}で1日${usage.limit}個までです（${formatIsoDateForDisplay({ value: usage.occurredOn })}：記録済み ${usage.consumedRounds}個 → 記録後 ${usage.roundsAfterEntry}個）`}
          </p>
        ))}
      </div>

      <LedgerEntrySubmitBar
        label={`${activeRowCount}件をまとめて保存`}
        isPending={isPending}
        disabled={activeRowCount === 0}
        error={error}
      />
    </form>
  );
}
