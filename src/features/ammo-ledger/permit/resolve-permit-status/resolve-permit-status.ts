import { isPermitActive } from "@/features/ammo-ledger/permit/compute-permit-expiry/compute-permit-expiry";

export type PermitStatus = "active" | "upcoming" | "used_up" | "expired";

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
