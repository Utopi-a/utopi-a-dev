"use client";

import { type ReactNode, useDeferredValue, useMemo, useState } from "react";
import type {
  ammoAcquisitionPermit,
  ammoLedgerEntry,
  ammoPermitEvent,
} from "@/db/schema/ammo-ledger";
import { LedgerFilterBar } from "@/features/ammo-ledger/components/ledger-table/ledger-filter-bar";
import { LedgerTable } from "@/features/ammo-ledger/components/ledger-table/ledger-table";
import { buildLedgerDisplayRows } from "@/features/ammo-ledger/ledger/build-ledger-display-rows/build-ledger-display-rows";
import { buildLedgerRowBalances } from "@/features/ammo-ledger/ledger/build-ledger-row-balances/build-ledger-row-balances";
import {
  filterLedgerDisplayRows,
  type LedgerRowGroup,
  sumLedgerRowFlows,
} from "@/features/ammo-ledger/ledger/filter-ledger-display-rows/filter-ledger-display-rows";
import type { LedgerLockState } from "@/features/ammo-ledger/ledger/lock/lock-state-types";
import type { LedgerPurpose } from "@/features/ammo-ledger/schema/ledger-purpose";

type LedgerTableShellProps = {
  entries: (typeof ammoLedgerEntry.$inferSelect)[];
  permitEvents: (typeof ammoPermitEvent.$inferSelect)[];
  permits: (typeof ammoAcquisitionPermit.$inferSelect)[];
  purpose: LedgerPurpose;
  today: string;
  from: string;
  to: string;
  permitBalances?: Map<string, number>;
  lapsedByPermitId: ReadonlyMap<string | null, number>;
  homeStorageExceededEntryIds?: string[];
  highlightedEntryId?: string | null;
  lockState?: LedgerLockState;
  savingEntryIds?: ReadonlySet<string>;
  emptyState: ReactNode;
};

const noMatchingRows = (
  <p className="py-10 text-center text-sm text-muted-foreground">条件に合う記録はありません。</p>
);

export function LedgerTableShell({
  entries,
  permitEvents,
  permits,
  purpose,
  today,
  from,
  to,
  permitBalances,
  lapsedByPermitId,
  homeStorageExceededEntryIds,
  highlightedEntryId,
  lockState,
  savingEntryIds,
  emptyState,
}: LedgerTableShellProps) {
  const displayRows = useMemo(
    () =>
      buildLedgerDisplayRows({
        entries,
        permitEvents,
        permits,
        purpose,
        today,
        lapsedByPermitId,
        from,
        to,
      }),
    [entries, permitEvents, permits, purpose, today, lapsedByPermitId, from, to],
  );
  const rowBalances = useMemo(
    () => buildLedgerRowBalances({ entries, from, to }),
    [entries, from, to],
  );

  const [group, setGroup] = useState<LedgerRowGroup>("all");
  const [query, setQuery] = useState("");
  // 行の多い年でも文字の入力が待たされないよう、表の描き直しは入力の後に回す。
  const tableQuery = useDeferredValue(query);
  const isFilterable = displayRows.some((row) => row.kind === "entry");
  const isFiltering = isFilterable && (group !== "all" || tableQuery.trim() !== "");
  const visibleRows = useMemo(
    () =>
      isFiltering
        ? filterLedgerDisplayRows({ rows: displayRows, group, query: tableQuery })
        : displayRows,
    [displayRows, group, isFiltering, tableQuery],
  );

  function clearFilter() {
    setGroup("all");
    setQuery("");
  }

  return (
    <div className="space-y-4">
      {isFilterable ? (
        <LedgerFilterBar
          group={group}
          query={query}
          onGroupChange={({ group: nextGroup }) => setGroup(nextGroup)}
          onQueryChange={({ query: nextQuery }) => setQuery(nextQuery)}
          onClear={clearFilter}
          summary={
            isFiltering
              ? { count: visibleRows.length, ...sumLedgerRowFlows({ rows: visibleRows }) }
              : null
          }
        />
      ) : null}
      <LedgerTable
        rows={visibleRows}
        allRows={displayRows}
        rowBalances={rowBalances}
        purpose={purpose}
        permitBalances={permitBalances}
        homeStorageExceededEntryIds={homeStorageExceededEntryIds}
        highlightedEntryId={highlightedEntryId}
        lockState={lockState}
        savingEntryIds={savingEntryIds}
        emptyState={isFiltering ? noMatchingRows : emptyState}
      />
    </div>
  );
}
