"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { AmmoLedgerNav } from "@/features/ammo-ledger/components/ammo-ledger-nav/ammo-ledger-nav";
import { AmmoLedgerOfflineNotice } from "@/features/ammo-ledger/components/ammo-ledger-offline-notice/ammo-ledger-offline-notice";
import { useAmmoLedgerOptimisticNav } from "@/features/ammo-ledger/components/ammo-ledger-optimistic-nav/ammo-ledger-optimistic-nav";
import { AmmoLedgerParentLink } from "@/features/ammo-ledger/components/ammo-ledger-parent-link/ammo-ledger-parent-link";
import {
  AmmoLedgerRefreshError,
  AmmoLedgerRefreshStatus,
} from "@/features/ammo-ledger/components/ammo-ledger-refresh-indicator/ammo-ledger-refresh-indicator";
import { ShellViewErrorBoundary } from "@/features/ammo-ledger/components/ammo-ledger-shell/shell-view-error-boundary";
import { PendingLedgerChangeAlerts } from "@/features/ammo-ledger/components/pending-ledger-change-alerts/pending-ledger-change-alerts";
import {
  createPreloadableShellView,
  type PreloadableShellView,
} from "@/features/ammo-ledger/components/preloadable-shell-view/preloadable-shell-view";
import { WorkspaceViewLoader } from "@/features/ammo-ledger/components/workspace-view-loader/workspace-view-loader";
import { matchesNavTarget } from "@/features/ammo-ledger/workspace/matches-nav-target/matches-nav-target";
import {
  type AmmoLedgerShellRoute,
  isWorkspaceShellRoute,
  resolveShellRoute,
} from "@/features/ammo-ledger/workspace/resolve-shell-route/resolve-shell-route";

const loading = () => <WorkspaceViewLoader />;

const shellViews: Record<AmmoLedgerShellRoute, PreloadableShellView> = {
  home: createPreloadableShellView({
    LazyView: dynamic(
      () =>
        import(
          "@/features/ammo-ledger/components/ammo-ledger-home-view/ammo-ledger-home-view"
        ).then((module) => module.AmmoLedgerHomeView),
      { loading },
    ),
    load: () =>
      import("@/features/ammo-ledger/components/ammo-ledger-home-view/ammo-ledger-home-view").then(
        (module) => module.AmmoLedgerHomeView,
      ),
  }),
  ledger: createPreloadableShellView({
    LazyView: dynamic(
      () =>
        import("@/features/ammo-ledger/components/ledger-view/ledger-view").then(
          (module) => module.LedgerView,
        ),
      { loading },
    ),
    load: () =>
      import("@/features/ammo-ledger/components/ledger-view/ledger-view").then(
        (module) => module.LedgerView,
      ),
  }),
  inventory: createPreloadableShellView({
    LazyView: dynamic(
      () =>
        import("@/features/ammo-ledger/components/inventory-view/inventory-view").then(
          (module) => module.InventoryView,
        ),
      { loading },
    ),
    load: () =>
      import("@/features/ammo-ledger/components/inventory-view/inventory-view").then(
        (module) => module.InventoryView,
      ),
  }),
  "settings-hub": createPreloadableShellView({
    LazyView: dynamic(
      () =>
        import(
          "@/features/ammo-ledger/components/ammo-ledger-settings-hub-view/ammo-ledger-settings-hub-view"
        ).then((module) => module.AmmoLedgerSettingsHubView),
      { loading },
    ),
    load: () =>
      import(
        "@/features/ammo-ledger/components/ammo-ledger-settings-hub-view/ammo-ledger-settings-hub-view"
      ).then((module) => module.AmmoLedgerSettingsHubView),
  }),
  "consume-new": createPreloadableShellView({
    LazyView: dynamic(
      () =>
        import("@/features/ammo-ledger/components/consume-new-view/consume-new-view").then(
          (module) => module.ConsumeNewView,
        ),
      { loading },
    ),
    load: () =>
      import("@/features/ammo-ledger/components/consume-new-view/consume-new-view").then(
        (module) => module.ConsumeNewView,
      ),
  }),
  "inflow-new": createPreloadableShellView({
    LazyView: dynamic(
      () =>
        import("@/features/ammo-ledger/components/inflow-new-view/inflow-new-view").then(
          (module) => module.InflowNewView,
        ),
      { loading },
    ),
    load: () =>
      import("@/features/ammo-ledger/components/inflow-new-view/inflow-new-view").then(
        (module) => module.InflowNewView,
      ),
  }),
  "bulk-new": createPreloadableShellView({
    LazyView: dynamic(
      () =>
        import("@/features/ammo-ledger/components/bulk-new-view/bulk-new-view").then(
          (module) => module.BulkNewView,
        ),
      { loading },
    ),
    load: () =>
      import("@/features/ammo-ledger/components/bulk-new-view/bulk-new-view").then(
        (module) => module.BulkNewView,
      ),
  }),
};

// 画面を切り替えた瞬間にビューの読込待ちが出ないよう、アイドル時に先読みする。
function usePreloadShellViews() {
  useEffect(() => {
    function preload() {
      for (const view of Object.values(shellViews)) void view.preload();
    }
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(preload, { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(preload, 1500);
    return () => clearTimeout(timer);
  }, []);
}

type AmmoLedgerShellProps = {
  children: ReactNode;
};

export function AmmoLedgerShell({ children }: AmmoLedgerShellProps) {
  const pathname = usePathname();
  const { activePath } = useAmmoLedgerOptimisticNav();
  const effectivePath = activePath ?? pathname;
  const shellRoute = resolveShellRoute({ path: effectivePath });
  usePreloadShellViews();

  if (shellRoute) {
    const { View: ShellView, preload } = shellViews[shellRoute];
    const showsWorkspace = isWorkspaceShellRoute({ route: shellRoute });
    return (
      <div className="space-y-5">
        <AmmoLedgerNav status={showsWorkspace ? <AmmoLedgerRefreshStatus /> : null} />
        <AmmoLedgerOfflineNotice />
        <PendingLedgerChangeAlerts />
        {showsWorkspace ? <AmmoLedgerRefreshError /> : null}
        <AmmoLedgerParentLink path={effectivePath} />
        <ShellViewErrorBoundary key={shellRoute} reloadView={preload}>
          <ShellView />
        </ShellViewErrorBoundary>
      </div>
    );
  }

  if (activePath && !matchesNavTarget({ target: activePath, current: pathname })) {
    return (
      <div className="space-y-5">
        <AmmoLedgerNav />
        <AmmoLedgerOfflineNotice />
        <WorkspaceViewLoader />
      </div>
    );
  }

  return <>{children}</>;
}
