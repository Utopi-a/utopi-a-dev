import { and, asc, eq, getTableColumns, gte, isNotNull, isNull, lte } from "drizzle-orm";
import { db } from "@/db";
import { ammoLedgerEntry, ammoTransaction } from "@/db/schema/ammo-ledger";
import type { LedgerPurpose } from "@/features/ammo-ledger/schema/ledger-purpose";

/** 帳簿行に、選んで記録した射撃場を添えて読む列。ammoTransaction を left join して使う */
export const ledgerEntryRowSelection = {
  ...getTableColumns(ammoLedgerEntry),
  // 帳簿の場所は記録時の射撃場名と住所の写しで、射撃場の改名後は登録名と一致しなくなるため、取引の range_id で判定する。
  recordedAtRange: isNotNull(ammoTransaction.rangeId).mapWith(Boolean),
  rangeId: ammoTransaction.rangeId,
};

export async function listLedgerEntries({
  userId,
  purpose,
  from,
  to,
}: {
  userId: string;
  purpose?: LedgerPurpose;
  from?: string;
  to?: string;
}) {
  const conditions = [eq(ammoLedgerEntry.userId, userId), isNull(ammoLedgerEntry.voidedAt)];

  if (purpose) {
    conditions.push(eq(ammoLedgerEntry.purpose, purpose));
  }
  if (from) {
    conditions.push(gte(ammoLedgerEntry.occurredOn, from));
  }
  if (to) {
    conditions.push(lte(ammoLedgerEntry.occurredOn, to));
  }

  return db
    .select(ledgerEntryRowSelection)
    .from(ammoLedgerEntry)
    .leftJoin(ammoTransaction, eq(ammoTransaction.id, ammoLedgerEntry.transactionId))
    .where(and(...conditions))
    .orderBy(
      asc(ammoLedgerEntry.occurredOn),
      asc(ammoLedgerEntry.dayOrder),
      asc(ammoLedgerEntry.createdAt),
    );
}
