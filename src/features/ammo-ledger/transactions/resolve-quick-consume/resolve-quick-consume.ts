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
  /** 今の登録内容の射撃場。保存すると帳簿の摘要にこの名称と住所が載る */
  rangeName: string;
  rangeAddress: string;
  presets: QuickConsumePreset[];
};

/**
 * 前回の射撃場での消費と同じ銃・弾・用途・射撃場で、今日の消費を箱単位で記録する候補を返す。
 * 法定の記録になるため、銃・弾・射撃場のどれかが今は登録されていなければ null を返し、別の候補で補わない。
 *
 * 射撃場は、前回の帳簿行に残る場所の文字ではなく登録内容から引く。保存時も登録内容を載せるため、改名後に
 * 前回の文字を見せると確認と記録が食い違う。削除済みの射撃場の文字は、狩猟・駆除の場所と区別できない。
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
  const range = workspace.ranges.find((item) => item.id === previous?.rangeId);
  if (!purpose || !isAmmoTypeFromPrevious || !ammoType || !gun || !range) {
    return null;
  }

  const previews = quickConsumeBoxCounts.map((boxCount) => {
    const payload = {
      inputKind: "consume" as const,
      occurredOn: getTokyoIsoDate({ now }),
      purpose,
      ammoTypeId: ammoType.id,
      gunId: gun.id,
      rangeId: range.id,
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
    rangeName: range.name,
    rangeAddress: range.address,
    presets: previews.map(({ preset }) => preset),
  };
}
