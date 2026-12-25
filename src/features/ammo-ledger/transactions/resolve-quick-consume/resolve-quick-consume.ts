import type { LedgerPurpose } from "@/features/ammo-ledger/schema/ledger-purpose";
import type { LedgerTransactionPayload } from "@/features/ammo-ledger/transactions/prepare-optimistic-ledger-entry/prepare-optimistic-ledger-entry";
import { previewLedgerEntry } from "@/features/ammo-ledger/transactions/preview-ledger-entry/preview-ledger-entry";
import { resolveAmmoTypeDefaults } from "@/features/ammo-ledger/transactions/resolve-ammo-type-defaults/resolve-ammo-type-defaults";
import type { AmmoLedgerWorkspace } from "@/features/ammo-ledger/workspace/ammo-ledger-workspace-types";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

// クレー射撃の1・2・4ラウンド（1ラウンド25発）に当たる箱数。
const quickConsumeBoxCounts = [1, 2, 4] as const;

export type QuickConsumePreset = {
  boxCount: number;
  rounds: number;
  payload: LedgerTransactionPayload & { inputKind: "consume" };
  /** 保存すると拒否される理由。保存できるときは null */
  error: string | null;
};

export type QuickConsume = {
  ammoTypeName: string;
  gunName: string;
  purpose: LedgerPurpose;
  purposeStock: number;
  /** 帳簿の摘要に載る、前回の場所 */
  location: string;
  consumedAtRange: boolean;
  presets: QuickConsumePreset[];
};

/**
 * 前回の消費と同じ銃・弾・用途・場所で、今日の消費を箱単位で記録する候補を返す。
 * 法定の記録になるため、前回の銃・弾・場所のどれかが今も使えると確かめられなければ null を返し、別の候補で補わない。
 */
export function resolveQuickConsume({
  workspace,
  now,
}: {
  workspace: AmmoLedgerWorkspace;
  now: Date;
}): QuickConsume | null {
  const { previous, purpose, isAmmoTypeFromPrevious } = resolveAmmoTypeDefaults({
    entries: workspace.entries,
    category: "consume",
    ammoTypes: workspace.inventoryItems.map((item) => item.ammoType),
  });
  const ammoType = workspace.inventoryItems.find(
    (item) => item.ammoType.id === previous?.ammoTypeId,
  )?.ammoType;
  const gun = workspace.guns.find((item) => item.id === previous?.gunId);
  if (!previous?.location || !purpose || !isAmmoTypeFromPrevious || !ammoType || !gun) {
    return null;
  }

  const { location, rangeId } = previous;
  // 射撃用は登録済みの射撃場でしか消費を記録できない。
  if (purpose === "shooting" && !rangeId) {
    return null;
  }

  const previews = quickConsumeBoxCounts.map((boxCount) => {
    const payload = {
      inputKind: "consume" as const,
      occurredOn: getTokyoIsoDate({ now }),
      purpose,
      ammoTypeId: ammoType.id,
      gunId: gun.id,
      ...(rangeId ? { rangeId } : { location }),
      outerBoxCount: 0,
      boxCount,
      looseRounds: 0,
    };
    const { purposeStock, error } = previewLedgerEntry({ workspace, payload, now });
    return {
      purposeStock,
      preset: { boxCount, rounds: boxCount * ammoType.roundsPerBox, payload, error },
    };
  });
  const { purposeStock } = previews[0];
  if (purposeStock <= 0) {
    return null;
  }

  return {
    ammoTypeName: ammoType.name,
    gunName: gun.name,
    purpose,
    purposeStock,
    location,
    consumedAtRange: rangeId !== null,
    presets: previews.map(({ preset }) => preset),
  };
}
