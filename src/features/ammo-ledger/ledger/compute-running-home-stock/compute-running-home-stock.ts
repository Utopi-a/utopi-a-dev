import {
  applyStockEntry,
  type StockTimelineEntry,
  sortStockEntries,
} from "@/features/ammo-ledger/ledger/compute-stock/compute-stock";
import { homeStorageRoundLimit } from "@/features/ammo-ledger/schema/home-storage-limit";
import type { LedgerCategory } from "@/features/ammo-ledger/schema/ledger-category";

// 帳簿行の category は DB の text 列のまま受け取り、呼び出しごとに全履歴を複製させない。
type HomeStockEntry = Omit<StockTimelineEntry, "category"> & { category: string; id: string };

export function computeRunningHomeStock({
  entries,
}: {
  entries: readonly HomeStockEntry[];
}): Map<string, number> {
  const stockByEntryId = new Map<string, number>();
  const stockByPurpose = new Map<string, number>();
  let total = 0;

  for (const entry of sortStockEntries({ entries })) {
    total += applyStockEntry({
      stock: stockByPurpose,
      entry: entry as typeof entry & { category: LedgerCategory },
    });
    stockByEntryId.set(entry.id, total);
  }

  return stockByEntryId;
}

export function evaluateHomeStorageLimit({
  entries,
  limit = homeStorageRoundLimit,
}: {
  entries: readonly HomeStockEntry[];
  limit?: number;
}) {
  const runningStock = computeRunningHomeStock({ entries });
  let currentStock = 0;
  let peakStock = runningStock.size === 0 ? 0 : Number.NEGATIVE_INFINITY;
  const exceededEntryIds: string[] = [];
  for (const [id, stock] of runningStock) {
    currentStock = stock;
    peakStock = Math.max(peakStock, stock);
    if (stock > limit) exceededEntryIds.push(id);
  }
  const lastExceededEntryId = exceededEntryIds.at(-1);

  return {
    currentStock,
    peakStock,
    limit,
    isCurrentlyExceeded: currentStock > limit,
    hasExceededBefore: peakStock > limit,
    exceededEntryIds,
    lastExceededOn: entries.find((entry) => entry.id === lastExceededEntryId)?.occurredOn ?? null,
  };
}
