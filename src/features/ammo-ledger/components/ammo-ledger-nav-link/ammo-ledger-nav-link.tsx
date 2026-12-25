"use client";

import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";
import { useOpenAmmoLedgerHref } from "@/features/ammo-ledger/navigation/use-open-ammo-ledger-href/use-open-ammo-ledger-href";
import { isClientShellNavPath } from "@/features/ammo-ledger/workspace/resolve-shell-route/resolve-shell-route";

type AmmoLedgerNavLinkProps = {
  href: string;
  className?: string;
  children: ReactNode;
};

// 修飾キー付きや中ボタンのクリックは、新しいタブ・ウィンドウで開けるようブラウザに任せる。
function isPlainLeftClick({ event }: { event: MouseEvent }): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function AmmoLedgerNavLink({ href, className, children }: AmmoLedgerNavLinkProps) {
  const openHref = useOpenAmmoLedgerHref();
  const isShellPath = isClientShellNavPath({ path: href });

  return (
    <Link
      href={href}
      // 帳簿・残弾などはクライアントで描画するため、サーバーへ先読みしない。
      prefetch={isShellPath ? false : undefined}
      onClick={(event) => {
        if (!isPlainLeftClick({ event })) return;
        event.preventDefault();
        openHref({ href });
      }}
      className={className}
    >
      {children}
    </Link>
  );
}
