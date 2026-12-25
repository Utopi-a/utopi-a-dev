const clientShellPaths = {
  home: "/lab/ammo-ledger",
  ledger: "/lab/ammo-ledger/ledger",
  inventory: "/lab/ammo-ledger/inventory",
  "settings-hub": "/lab/ammo-ledger/settings",
  "consume-new": "/lab/ammo-ledger/consume/new",
  "inflow-new": "/lab/ammo-ledger/inflow/new",
  "bulk-new": "/lab/ammo-ledger/bulk/new",
} as const;

export type AmmoLedgerShellRoute = keyof typeof clientShellPaths;

const shellRouteByPath = new Map(
  (Object.keys(clientShellPaths) as AmmoLedgerShellRoute[]).map((route) => [
    clientShellPaths[route] as string,
    route,
  ]),
);

export function resolveShellRoute({ path }: { path: string }): AmmoLedgerShellRoute | null {
  return shellRouteByPath.get(path.split(/[?#]/, 1)[0]) ?? null;
}

export function isClientShellNavPath({ path }: { path: string }): boolean {
  return resolveShellRoute({ path }) !== null;
}

/**
 * サーバーの初期描画で帳簿データを読み、更新状況を出す画面。
 * 記録の入力画面は、帳簿の読み込みを待たせず表示してから端末側で取得するため含めない。
 */
export function isWorkspaceShellRoute({ route }: { route: AmmoLedgerShellRoute }): boolean {
  return route === "ledger" || route === "inventory";
}
