"use client";

import { AmmoLedgerShellLink } from "@/features/ammo-ledger/components/ammo-ledger-shell-link/ammo-ledger-shell-link";
import { resolveParentPage } from "@/features/ammo-ledger/navigation/resolve-parent-page/resolve-parent-page";

/** ホーム画面に追加したアプリにはブラウザの戻るボタンがないため、一つ上の画面へのリンクを常に出す。 */
export function AmmoLedgerParentLink({ path }: { path: string }) {
  const parentPage = resolveParentPage({ path });
  if (!parentPage) {
    return null;
  }

  return (
    // 44px のタップ領域を保ったまま、見出しとの間を詰める。
    <AmmoLedgerShellLink
      href={parentPage.href}
      className="-mt-3 mb-1 flex min-h-11 w-fit items-center pr-3 text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      ← {parentPage.label}
    </AmmoLedgerShellLink>
  );
}
