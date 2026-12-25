"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useAmmoLedgerClientNav } from "@/features/ammo-ledger/navigation/use-ammo-ledger-client-nav/use-ammo-ledger-client-nav";

/** 端末内で描画できる画面は通信なしで開き、それ以外は Next.js のルーターで開く。 */
export function useOpenAmmoLedgerHref() {
  const router = useRouter();
  const { navigate } = useAmmoLedgerClientNav();
  return useCallback(
    ({ href }: { href: string }) => {
      if (!navigate({ href })) router.push(href);
    },
    [navigate, router],
  );
}
