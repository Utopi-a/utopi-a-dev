"use client";

import { useOpenAmmoLedgerHref } from "@/features/ammo-ledger/navigation/use-open-ammo-ledger-href/use-open-ammo-ledger-href";
import { useRequestAmmoLedgerWorkspaceRevalidation } from "@/features/ammo-ledger/workspace/use-ammo-ledger-workspace/use-ammo-ledger-workspace";

export function useAmmoLedgerMutationNavigation() {
  const openHref = useOpenAmmoLedgerHref();
  const requestRevalidation = useRequestAmmoLedgerWorkspaceRevalidation();
  return ({ href }: { href: string }) => {
    openHref({ href });
    requestRevalidation();
  };
}
