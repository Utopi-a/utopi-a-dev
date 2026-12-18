import type { ammoLedgerEntry, ammoPermitEvent } from "@/db/schema/ammo-ledger";
import { isPermitActive } from "@/features/ammo-ledger/permit/compute-permit-expiry/compute-permit-expiry";
import {
  computeCurrentPermitState,
  filterByPurpose,
} from "@/features/ammo-ledger/permit/compute-running-permit-balance/compute-running-permit-balance";
import type { LedgerCategory } from "@/features/ammo-ledger/schema/ledger-category";
import { ledgerPurposes } from "@/features/ammo-ledger/schema/ledger-purpose";
import type { PermitEventKind } from "@/features/ammo-ledger/schema/permit-event-kind";

export type PermitStatus = "active" | "upcoming" | "used_up" | "expired";

type PermitPeriod = { id: string; grantedOn: string; expiresOn: string };

/**
 * 今日時点の許可の状態。remaining は、有効期間中なら computeCurrentPermitState の
 * remainingByPermitId の値、期限後なら lapsedByPermitId の値（失効で消えた残り）。
 * 残りがなければ、期限の前後を問わず使い切りとする。
 */
export function resolvePermitStatus({
  grantedOn,
  expiresOn,
  remaining,
  today,
}: {
  grantedOn: string;
  expiresOn: string;
  remaining: number;
  today: string;
}): PermitStatus {
  if (today < grantedOn) {
    return "upcoming";
  }
  if (remaining <= 0) {
    return "used_up";
  }
  return isPermitActive({ grantedOn, expiresOn, today }) ? "active" : "expired";
}

export function isPermitEnded({ status }: { status: PermitStatus }): boolean {
  return status === "used_up" || status === "expired";
}

/**
 * 許可ごとの今日の残りと状態。譲受記録は用途の中の許可から差し引くため、残りは用途ごとに計算する。
 */
export function resolvePermitStatuses<Permit extends PermitPeriod>({
  permits,
  permitEvents,
  ledgerEntries,
  today,
}: {
  permits: Permit[];
  permitEvents: (typeof ammoPermitEvent.$inferSelect)[];
  ledgerEntries: (typeof ammoLedgerEntry.$inferSelect)[];
  today: string;
}): { permit: Permit; remaining: number; status: PermitStatus }[] {
  const remainingByPermitId = new Map<string | null, number>();
  const lapsedByPermitId = new Map<string | null, number>();
  for (const purpose of ledgerPurposes) {
    const state = computeCurrentPermitState({
      permitEvents: filterByPurpose({ rows: permitEvents, purpose }).map((event) => ({
        ...event,
        eventKind: event.eventKind as PermitEventKind,
      })),
      ledgerEntries: filterByPurpose({ rows: ledgerEntries, purpose }).map((entry) => ({
        ...entry,
        category: entry.category as LedgerCategory,
      })),
      today,
    });
    for (const [permitId, remaining] of state.remainingByPermitId) {
      remainingByPermitId.set(permitId, remaining);
    }
    for (const [permitId, lapsed] of state.lapsedByPermitId) {
      lapsedByPermitId.set(permitId, lapsed);
    }
  }

  return permits.map((permit) => {
    const remaining = remainingByPermitId.get(permit.id) ?? 0;
    const status = resolvePermitStatus({
      grantedOn: permit.grantedOn,
      expiresOn: permit.expiresOn,
      remaining: today > permit.expiresOn ? (lapsedByPermitId.get(permit.id) ?? 0) : remaining,
      today,
    });
    return { permit, remaining, status };
  });
}
