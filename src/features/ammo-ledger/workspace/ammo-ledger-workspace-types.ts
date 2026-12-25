import type {
  ammoAcquisitionPermit,
  ammoGun,
  ammoLedgerEntry,
  ammoLedgerProfile,
  ammoPermitEvent,
  ammoRange,
  ammoType,
} from "@/db/schema/ammo-ledger";
import type { LedgerLockState } from "@/features/ammo-ledger/ledger/lock/lock-state-types";

export type AmmoLedgerInventoryItem = {
  ammoType: typeof ammoType.$inferSelect;
  bookStock: number;
};

export type LedgerEntryRow = typeof ammoLedgerEntry.$inferSelect & {
  /** 射撃場を選んで記録した行か（取引に range_id が残っているか）。府令12条の1日の上限の区分に使う */
  recordedAtRange: boolean;
  /** 選んで記録した射撃場。同じ射撃場でもう一度記録するときに使う */
  rangeId: string | null;
};

export type AmmoLedgerWorkspace = {
  entries: LedgerEntryRow[];
  permitEvents: (typeof ammoPermitEvent.$inferSelect)[];
  permits: (typeof ammoAcquisitionPermit.$inferSelect)[];
  profile: typeof ammoLedgerProfile.$inferSelect | null;
  inventoryItems: AmmoLedgerInventoryItem[];
  guns: (typeof ammoGun.$inferSelect)[];
  ranges: (typeof ammoRange.$inferSelect)[];
  lockState: LedgerLockState;
};
