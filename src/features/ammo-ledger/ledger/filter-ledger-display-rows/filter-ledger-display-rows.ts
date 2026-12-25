import { classifyLedgerEntryFlow } from "@/features/ammo-ledger/documents/classify-ledger-entry-flow/classify-ledger-entry-flow";
import type { LedgerDisplayRow } from "@/features/ammo-ledger/ledger/build-ledger-display-rows/build-ledger-display-rows";
import {
  type LedgerCategory,
  ledgerCategoryLabels,
} from "@/features/ammo-ledger/schema/ledger-category";
import {
  buildSearchMatcher,
  buildSearchText,
} from "@/features/ammo-ledger/search/search-text/search-text";

export const ledgerRowGroups = ["all", "consume", "acquire", "other"] as const;

export type LedgerRowGroup = (typeof ledgerRowGroups)[number];

export const ledgerRowGroupLabels: Record<LedgerRowGroup, string> = {
  all: "すべて",
  consume: "消費",
  acquire: "譲受",
  other: "その他",
};

function resolveRowGroup({ row }: { row: LedgerDisplayRow }): Exclude<LedgerRowGroup, "all"> {
  const category = row.kind === "entry" ? row.entry.category : null;
  return category === "consume" || category === "acquire" ? category : "other";
}

function buildRowSearchText({ row }: { row: LedgerDisplayRow }): string {
  if (row.kind !== "entry") {
    return buildSearchText({
      fields: [
        row.kind === "permit_carryover" ? "繰越" : "許可残数失効",
        row.permitName,
        row.permitPurpose,
      ],
    });
  }
  const { entry } = row;
  return buildSearchText({
    fields: [
      ledgerCategoryLabels[entry.category as LedgerCategory],
      entry.ammoTypeName,
      entry.location,
      entry.counterpartyName,
      entry.counterpartyAddress,
      entry.gunName,
      entry.gunNumber,
      entry.gunPermitNumber,
      entry.ledgerNote,
    ],
  });
}

/**
 * 表示する行だけを絞る。残数は記録の並び全体で決まるため、絞った行から計算し直さず、
 * 全行で計算した値を行の ID で引いて表示する。
 */
export function filterLedgerDisplayRows({
  rows,
  group,
  query,
}: {
  rows: LedgerDisplayRow[];
  group: LedgerRowGroup;
  query: string;
}): LedgerDisplayRow[] {
  const matches = buildSearchMatcher({ query });
  return rows.filter(
    (row) =>
      (group === "all" || resolveRowGroup({ row }) === group) &&
      (!matches || matches(buildRowSearchText({ row }))),
  );
}

/** 受入と払出の合計。繰越は残数そのもので増減ではないため、どちらにも含めない。 */
export function sumLedgerRowFlows({ rows }: { rows: LedgerDisplayRow[] }): {
  received: number;
  paid: number;
} {
  let received = 0;
  let paid = 0;
  for (const row of rows) {
    if (row.kind !== "entry" || row.entry.category === "carryover") continue;
    const { category, quantity } = row.entry;
    if (classifyLedgerEntryFlow({ category, quantity }) === "receive") {
      received += Math.abs(quantity);
    } else {
      paid += Math.abs(quantity);
    }
  }
  return { received, paid };
}
