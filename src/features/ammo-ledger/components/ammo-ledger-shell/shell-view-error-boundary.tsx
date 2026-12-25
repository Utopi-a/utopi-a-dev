"use client";

import { Component, type ReactNode } from "react";
import { AmmoLedgerRouteError } from "@/features/ammo-ledger/components/ammo-ledger-route-error/ammo-ledger-route-error";

type ShellViewErrorBoundaryProps = {
  /** 画面のスクリプトを取り直し、使えるようになったかを返す */
  reloadView: () => Promise<boolean>;
  children: ReactNode;
};

/**
 * シェルの画面は layout で描画するため、error.tsx では受け止められない。
 * 圏外でスクリプトを読み込めなかったときも、ナビを残したまま再試行できるようにする。
 */
export class ShellViewErrorBoundary extends Component<
  ShellViewErrorBoundaryProps,
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <AmmoLedgerRouteError
        reset={() => {
          void this.props.reloadView().then((isLoaded) => {
            if (isLoaded) {
              this.setState({ hasError: false });
              return;
            }
            // 一度失敗したスクリプトは同じページでは取り直されないため、ページごと読み込み直す。
            window.location.reload();
          });
        }}
      />
    );
  }
}
