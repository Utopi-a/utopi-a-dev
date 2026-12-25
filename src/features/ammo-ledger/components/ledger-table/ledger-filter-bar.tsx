"use client";

import { SearchField } from "@/features/ammo-ledger/components/search-field/search-field";
import {
  type LedgerRowGroup,
  ledgerRowGroupLabels,
  ledgerRowGroups,
} from "@/features/ammo-ledger/ledger/filter-ledger-display-rows/filter-ledger-display-rows";
import { formatStockQuantity } from "@/features/ammo-ledger/ledger/format-ledger-quantity/format-ledger-quantity";
import { cn } from "@/lib/cn";

type LedgerFilterBarProps = {
  group: LedgerRowGroup;
  query: string;
  onGroupChange: ({ group }: { group: LedgerRowGroup }) => void;
  onQueryChange: ({ query }: { query: string }) => void;
  onClear: () => void;
  /** 絞り込み中だけ渡す、該当した行の集計 */
  summary: { count: number; received: number; paid: number } | null;
};

export function LedgerFilterBar({
  group,
  query,
  onGroupChange,
  onQueryChange,
  onClear,
  summary,
}: LedgerFilterBarProps) {
  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <fieldset className="grid min-w-0 grid-cols-4 gap-1.5 sm:flex sm:shrink-0">
          <legend className="sr-only">区分で絞り込む</legend>
          {ledgerRowGroups.map((option) => {
            const isActive = option === group;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={isActive}
                onClick={() => onGroupChange({ group: option })}
                className={cn(
                  "min-h-11 touch-manipulation rounded-full border px-3 text-sm transition-colors sm:min-h-9 sm:px-3.5",
                  isActive
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {ledgerRowGroupLabels[option]}
              </button>
            );
          })}
        </fieldset>
        <SearchField
          label="弾種・場所・相手方・銃・摘要で検索"
          value={query}
          onChange={({ value }) => onQueryChange({ query: value })}
          className="min-w-0 flex-1"
        />
      </div>
      {summary ? (
        <div className="flex min-h-11 items-center justify-between gap-3 text-sm sm:min-h-9">
          <p role="status" className="flex flex-wrap gap-x-3 tabular-nums">
            <span className="font-medium">{summary.count}件</span>
            {summary.received > 0 ? (
              <span>受入 +{formatStockQuantity({ quantity: summary.received })}</span>
            ) : null}
            {summary.paid > 0 ? (
              <span>払出 −{formatStockQuantity({ quantity: summary.paid })}</span>
            ) : null}
          </p>
          <button
            type="button"
            onClick={onClear}
            className="min-h-11 shrink-0 touch-manipulation text-muted-foreground underline-offset-4 hover:text-foreground hover:underline sm:min-h-9"
          >
            絞り込みを解除
          </button>
        </div>
      ) : null}
    </div>
  );
}
