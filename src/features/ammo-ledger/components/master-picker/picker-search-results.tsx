"use client";

import { type ReactNode, type RefObject, useState } from "react";
import { Button } from "@/components/ui/button";
import type { PickerSearchResult } from "@/features/ammo-ledger/catalog/search-picker-entries/search-picker-entries";

const initialVisibleCount = 80;

type PickerSearchResultsProps = {
  scrollRef: RefObject<HTMLDivElement | null>;
  query: string;
  results: PickerSearchResult[];
  renderResult: (result: PickerSearchResult) => ReactNode;
  manualEntry: ReactNode;
};

export function PickerSearchResults({
  scrollRef,
  query,
  results,
  renderResult,
  manualEntry,
}: PickerSearchResultsProps) {
  // 検索語を変えたら、また先頭の件数だけに戻す。
  const [expandedQuery, setExpandedQuery] = useState<string | null>(null);
  const visibleResults = expandedQuery === query ? results : results.slice(0, initialVisibleCount);

  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2">
      <p role="status" className="py-1 text-xs text-muted-foreground tabular-nums">
        {results.length > 0
          ? `${results.length}件`
          : `「${query.trim()}」に一致する項目がありません。`}
      </p>
      {visibleResults.map(renderResult)}
      {visibleResults.length < results.length ? (
        <Button
          type="button"
          variant="outline"
          className="my-3 h-11 w-full"
          onClick={() => setExpandedQuery(query)}
        >
          すべて表示（{results.length}件）
        </Button>
      ) : null}
      {manualEntry}
    </div>
  );
}
