import type {
  ammoAcquisitionPermit,
  ammoLedgerEntry,
  ammoPermitEvent,
} from "@/db/schema/ammo-ledger";
import { AcquisitionPermitRowActions } from "@/features/ammo-ledger/components/acquisition-permit-row-actions/acquisition-permit-row-actions";
import { MasterListItem } from "@/features/ammo-ledger/components/master-list-item/master-list-item";
import { formatStockQuantity } from "@/features/ammo-ledger/ledger/format-ledger-quantity/format-ledger-quantity";
import { formatPermitExpiryLabel } from "@/features/ammo-ledger/permit/compute-permit-expiry/compute-permit-expiry";
import { computeUnlicensedQuotaReturnDeadline } from "@/features/ammo-ledger/permit/compute-unlicensed-quota-return-deadline/compute-unlicensed-quota-return-deadline";
import {
  isPermitEnded,
  type PermitStatus,
  resolvePermitStatuses,
} from "@/features/ammo-ledger/permit/resolve-permit-status/resolve-permit-status";
import { isUnlicensedAcquisitionPermit } from "@/features/ammo-ledger/schema/acquisition-permit-kind";
import {
  type LedgerPurpose,
  ledgerPurposeLabels,
} from "@/features/ammo-ledger/schema/ledger-purpose";
import { formatIsoDateForDisplay } from "@/lib/date/format-iso-date-for-display";

type AcquisitionPermit = typeof ammoAcquisitionPermit.$inferSelect;

type AcquisitionPermitListProps = {
  permits: AcquisitionPermit[];
  permitEvents: (typeof ammoPermitEvent.$inferSelect)[];
  ledgerEntries: (typeof ammoLedgerEntry.$inferSelect)[];
  today: string;
};

type PermitListItem = {
  permit: AcquisitionPermit;
  remaining: number;
  status: PermitStatus;
  isCarryover: boolean;
};

function isAwaitingReturn({ item }: { item: PermitListItem }): boolean {
  return item.status === "expired" && !item.permit.returnedOn;
}

function formatStatusLabel({ item }: { item: PermitListItem }): string {
  const { permit } = item;
  if (permit.returnedOn) {
    return `${formatBaseStatusLabel({ item })}・返納済み ${formatIsoDateForDisplay({ value: permit.returnedOn })}`;
  }
  if (isAwaitingReturn({ item }) && isUnlicensedAcquisitionPermit(permit)) {
    const deadline = computeUnlicensedQuotaReturnDeadline({ expiresOn: permit.expiresOn });
    return `${formatBaseStatusLabel({ item })}・返納期限 ${formatIsoDateForDisplay({ value: deadline })}`;
  }
  return formatBaseStatusLabel({ item });
}

function formatBaseStatusLabel({ item }: { item: PermitListItem }): string {
  switch (item.status) {
    case "active":
      return `残り ${formatStockQuantity({ quantity: item.remaining })}`;
    case "upcoming":
      return "開始前";
    case "used_up":
      return "使い切り";
    case "expired":
      return "期限切れ";
  }
}

function PermitRow({ item, today }: { item: PermitListItem; today: string }) {
  const { permit, status } = item;
  const isEnded = isPermitEnded({ status });
  const isUnlicensed = isUnlicensedAcquisitionPermit(permit);

  return (
    <MasterListItem className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium">
            {permit.name} — {permit.permitPurpose}
          </span>
          {item.isCarryover ? (
            <span className="rounded-full border border-border/70 px-2 py-0.5 text-xs text-muted-foreground">
              年初繰越
            </span>
          ) : null}
        </span>
        <span
          className={
            status === "active"
              ? "mt-0.5 block font-medium tabular-nums"
              : "mt-0.5 block text-muted-foreground"
          }
        >
          {formatStatusLabel({ item })}
        </span>
        <span className="mt-0.5 block text-muted-foreground">
          {ledgerPurposeLabels[permit.ledgerPurpose as LedgerPurpose]} /{" "}
          {isUnlicensed ? "開始" : "付与"} {formatIsoDateForDisplay({ value: permit.grantedOn })} /{" "}
          {isUnlicensed ? "上限" : "許可"} {formatStockQuantity({ quantity: permit.quantity })} /{" "}
          {isEnded
            ? `${formatIsoDateForDisplay({ value: permit.expiresOn })}まで`
            : formatPermitExpiryLabel({ expiresOn: permit.expiresOn, today })}
        </span>
      </span>
      <AcquisitionPermitRowActions
        permitId={permit.id}
        permitReturn={
          // 返納後に帳簿の訂正で状態が変わることがあるため、記録済みなら状態に関係なく取り消せるようにする
          status === "expired" || permit.returnedOn
            ? {
                documentName: isUnlicensed ? "無許可譲受票" : "許可証",
                grantedOn: permit.grantedOn,
                returnedOn: permit.returnedOn,
                today,
              }
            : undefined
        }
      />
    </MasterListItem>
  );
}

export function AcquisitionPermitList({
  permits,
  permitEvents,
  ledgerEntries,
  today,
}: AcquisitionPermitListProps) {
  if (permits.length === 0) {
    return <p className="text-sm text-muted-foreground">まだ登録がありません。</p>;
  }

  const carryoverPermitIds = new Set(
    permitEvents.flatMap((event) =>
      event.eventKind === "carryover" && event.permitId ? [event.permitId] : [],
    ),
  );
  const items = resolvePermitStatuses({ permits, permitEvents, ledgerEntries, today }).map(
    (item): PermitListItem => ({ ...item, isCarryover: carryoverPermitIds.has(item.permit.id) }),
  );
  const currentItems = [
    ...items.filter((item) => item.status === "active"),
    ...items.filter((item) => item.status === "upcoming"),
  ];
  const endedItems = items.filter(isPermitEnded);
  // 期限切れで未返納の許可証・無許可譲受票は返し忘れを防ぐため折りたたまずに出す。
  // 使い切った許可は利用者が必ず返納しているため、返納を追わない
  const awaitingReturnItems = endedItems.filter((item) => isAwaitingReturn({ item }));
  const closedItems = endedItems.filter((item) => !awaitingReturnItems.includes(item));

  return (
    <div className="space-y-4">
      {currentItems.length > 0 ? (
        <ul className="divide-y divide-border/50 text-sm">
          {currentItems.map((item) => (
            <PermitRow key={item.permit.id} item={item} today={today} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">有効な許可・開始前の許可はありません。</p>
      )}
      {awaitingReturnItems.length > 0 ? (
        <section aria-labelledby="permit-awaiting-return-heading" className="space-y-2">
          <h3 id="permit-awaiting-return-heading" className="text-sm font-medium">
            返納待ち（{awaitingReturnItems.length}件）
          </h3>
          <ul className="divide-y divide-border/50 text-sm">
            {awaitingReturnItems.map((item) => (
              <PermitRow key={item.permit.id} item={item} today={today} />
            ))}
          </ul>
        </section>
      ) : null}
      {closedItems.length > 0 ? (
        <details className="rounded-lg border border-border/60 px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium text-muted-foreground">
            終了した許可（{closedItems.length}件）
          </summary>
          <ul className="mt-3 divide-y divide-border/50 text-sm">
            {closedItems.map((item) => (
              <PermitRow key={item.permit.id} item={item} today={today} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
