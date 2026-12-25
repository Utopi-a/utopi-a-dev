import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AmmoLedgerOptimisticNavProvider } from "@/features/ammo-ledger/components/ammo-ledger-optimistic-nav/ammo-ledger-optimistic-nav";
import { AmmoLedgerSwrProvider } from "@/features/ammo-ledger/workspace/ammo-ledger-swr-provider/ammo-ledger-swr-provider";
import type { AmmoLedgerWorkspace } from "@/features/ammo-ledger/workspace/ammo-ledger-workspace-types";
import {
  buildTestEntry,
  buildTestWorkspace,
} from "@/features/ammo-ledger/workspace/build-test-workspace/build-test-workspace";
import { LedgerView } from "./ledger-view";

const { browserLocation, push } = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    push: vi.fn(),
    browserLocation: {
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      notify() {
        for (const listener of listeners) listener();
      },
    },
  };
});

// Next.js の useSearchParams と同じく、history の書き換えで再描画させる。
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useRouter: () => ({ push, refresh: vi.fn() }),
    usePathname: () => window.location.pathname,
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(browserLocation.subscribe, () => window.location.search),
      ),
  };
});

vi.mock("@/features/ammo-ledger/transactions/void-ledger-entry/void-ledger-entry-action", () => ({
  voidLedgerEntryAction: vi.fn(),
}));
vi.mock(
  "@/features/ammo-ledger/transactions/reorder-ledger-entry/reorder-ledger-entry-action",
  () => ({ reorderLedgerEntryAction: vi.fn() }),
);

const entries = [
  buildTestEntry({
    id: "carryover-2025",
    category: "carryover",
    occurredOn: "2025-01-01",
    quantity: 100,
  }),
  buildTestEntry({
    id: "consume-2025",
    category: "consume",
    occurredOn: "2025-06-15",
    quantity: 10,
  }),
  buildTestEntry({
    id: "consume-2026",
    category: "consume",
    occurredOn: "2026-04-01",
    quantity: 20,
  }),
  buildTestEntry({
    id: "hunting-2026",
    category: "acquire",
    purpose: "hunting",
    occurredOn: "2026-05-01",
    quantity: 50,
  }),
];

function renderLedgerView({
  search,
  workspace = buildTestWorkspace({ entries }),
}: {
  search: string;
  workspace?: AmmoLedgerWorkspace;
}) {
  window.history.replaceState(null, "", `/lab/ammo-ledger/ledger${search}`);
  return render(
    <AmmoLedgerOptimisticNavProvider>
      <AmmoLedgerSwrProvider initialWorkspace={{ ownerName: "テスト利用者", workspace }}>
        <LedgerView />
      </AmmoLedgerSwrProvider>
    </AmmoLedgerOptimisticNavProvider>,
  );
}

function shownEntryIds() {
  const table = screen.getByRole("table");
  return [...table.querySelectorAll("[data-ledger-entry-id]")].map((row) =>
    row.getAttribute("data-ledger-entry-id"),
  );
}

describe("LedgerView", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-13T03:00:00Z"));
    vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => {}));
    Object.defineProperty(window.HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
    const replaceState = window.history.replaceState.bind(window.history);
    vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
      replaceState(...args);
      browserLocation.notify();
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(window.HTMLElement.prototype, "scrollIntoView");
  });

  it("年の指定がなければ今年の記録だけを表示し、件数も今年の分を数える", () => {
    renderLedgerView({ search: "?purpose=shooting" });

    expect(shownEntryIds()).toEqual(["consume-2026"]);
    expect(screen.getByRole("button", { name: "射撃用 1件" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "狩猟用 1件" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "2026年を印刷する →" })).toBeInTheDocument();
  });

  it("年を選ぶとその年の記録を表示し、印刷も同じ年にする", () => {
    renderLedgerView({ search: "?purpose=shooting" });

    fireEvent.change(screen.getByLabelText("対象年"), { target: { value: "2025" } });

    expect(new URLSearchParams(window.location.search).get("year")).toBe("2025");
    expect(shownEntryIds()).toEqual(["carryover-2025", "consume-2025"]);
    fireEvent.click(screen.getByRole("button", { name: "2025年を印刷する →" }));
    expect(push).toHaveBeenCalledWith("/lab/ammo-ledger/ledger/print?year=2025");
  });

  it("空の選択肢を選んでも年を変えない", () => {
    renderLedgerView({ search: "?purpose=shooting&year=2025" });

    fireEvent.change(screen.getByLabelText("対象年"), { target: { value: "" } });

    expect(screen.getByRole("button", { name: "2025年を印刷する →" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^0年/ })).not.toBeInTheDocument();
  });

  it("用途を切り替えても選んだ年を保つ", () => {
    renderLedgerView({ search: "?purpose=shooting&year=2025" });

    fireEvent.click(screen.getByRole("button", { name: "狩猟用 0件" }));

    const params = new URLSearchParams(window.location.search);
    expect(params.get("purpose")).toBe("hunting");
    expect(params.get("year")).toBe("2025");
  });

  it("保存直後の記録を指定して開いたときは、その記録の年を表示する", () => {
    renderLedgerView({ search: "?purpose=shooting&entry=consume-2025" });

    expect(shownEntryIds()).toEqual(["carryover-2025", "consume-2025"]);
    expect(screen.getByText("保存した記録を強調表示しています。")).toBeInTheDocument();
  });

  it("帳簿残数（全用途）は対象年より前の記録も含めて数える", () => {
    renderLedgerView({ search: "?purpose=shooting" });

    const totalStock = screen.getByText("帳簿残数（全用途）").parentElement as HTMLElement;
    expect(within(totalStock).getByRole("definition")).toHaveTextContent("120個");
  });

  it("確定済みの日付を見出しと行のシートに示し、確定・ロックの設定へ案内する", () => {
    renderLedgerView({
      search: "?purpose=shooting&year=2025",
      workspace: buildTestWorkspace({
        entries,
        lockState: { isLocked: true, lockedThrough: "2025-12-31" },
      }),
    });

    expect(screen.getByRole("link", { name: "2025/12/31 まで確定済み →" })).toHaveAttribute(
      "href",
      "/lab/ammo-ledger/settings/ledger-lock",
    );
    fireEvent.click(within(screen.getByRole("table")).getByText("2025/06/15"));
    const sheet = screen.getByRole("dialog");
    expect(sheet).toHaveTextContent("この期間はロック済みのため編集・取消できません。");
    expect(
      within(sheet).getByRole("link", { name: "2025/12/31 まで確定済み →" }),
    ).toBeInTheDocument();
  });

  it("用途を切り替えると強調表示を外し、表示中の年は保つ", () => {
    renderLedgerView({ search: "?purpose=shooting&entry=consume-2025" });
    expect(screen.getByText("保存した記録を強調表示しています。")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "狩猟用 0件" }));

    const params = new URLSearchParams(window.location.search);
    expect(params.get("entry")).toBeNull();
    expect(params.get("year")).toBe("2025");
    expect(screen.queryByText(/強調表示/)).not.toBeInTheDocument();
  });

  it("強調表示は解除でき、解除しても開いていた年のまま", () => {
    renderLedgerView({ search: "?purpose=shooting&entry=consume-2025" });

    fireEvent.click(screen.getByRole("button", { name: "強調を解除" }));

    expect(screen.queryByText(/強調表示/)).not.toBeInTheDocument();
    expect(shownEntryIds()).toEqual(["carryover-2025", "consume-2025"]);
  });

  it("ほかの用途の記録を指定されても、保存した記録として強調表示しない", () => {
    renderLedgerView({ search: "?purpose=hunting&entry=consume-2026" });

    expect(screen.queryByText("保存した記録を強調表示しています。")).not.toBeInTheDocument();
    expect(
      screen.getByText("指定された記録を表示できません。帳簿を再取得してください。"),
    ).toBeInTheDocument();
  });

  it("記録のない用途・年では、その用途と年に合わせて案内し、登録への導線を出す", () => {
    const { unmount } = renderLedgerView({ search: "?purpose=pest_control" });
    expect(screen.getByText("有害鳥獣駆除用の記録はまだありません。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "2026年の年初繰越を登録する" })).toHaveAttribute(
      "href",
      "/lab/ammo-ledger/settings/opening-balance?year=2026&purpose=pest_control",
    );
    expect(screen.getByRole("link", { name: "消費を記録する" })).toBeInTheDocument();
    unmount();

    renderLedgerView({ search: "?purpose=hunting&year=2025" });
    expect(screen.getByText("2025年の狩猟用の記録はありません。")).toBeInTheDocument();
  });

  it("用途の指定がなければ最後に見た用途で開く", () => {
    const { unmount } = renderLedgerView({ search: "?purpose=hunting" });
    unmount();

    renderLedgerView({ search: "" });

    expect(screen.getByText("狩猟の法定記録")).toBeInTheDocument();
    expect(shownEntryIds()).toEqual(["hunting-2026"]);
  });
});

describe("LedgerView の絞り込み", () => {
  const year = "2026";
  const slug = {
    ammoTypeId: "ammo-2",
    ammoTypeName: "架空スラッグ",
    ammoCartridgeType: "shotgun_slug",
    ammoGaugeNumber: null,
  };
  const filterEntries = [
    buildTestEntry({
      id: "opening",
      category: "carryover",
      occurredOn: `${year}-01-01`,
      quantity: 100,
    }),
    buildTestEntry({
      id: "buy-slug",
      category: "acquire",
      occurredOn: `${year}-02-01`,
      quantity: 50,
      counterpartyName: "カクウ銃砲店",
      ...slug,
    }),
    buildTestEntry({
      id: "shoot-1",
      category: "consume",
      occurredOn: `${year}-03-01`,
      quantity: 25,
      dayOrder: 0,
      location: "架空射撃場 千葉県",
      gunName: "架空上下二連",
    }),
    buildTestEntry({
      id: "shoot-slug",
      category: "consume",
      occurredOn: `${year}-03-01`,
      quantity: 10,
      dayOrder: 1,
      location: "別の射撃場 栃木県",
      ...slug,
    }),
    buildTestEntry({
      id: "shoot-2",
      category: "consume",
      occurredOn: `${year}-03-01`,
      quantity: 5,
      dayOrder: 2,
      location: "架空射撃場 千葉県",
    }),
    buildTestEntry({
      id: "discard",
      category: "dispose",
      occurredOn: `${year}-04-01`,
      quantity: 3,
      ledgerNote: "湿気のため",
    }),
  ];
  const permit = {
    id: "permit-1",
    userId: "user-1",
    kind: "permit",
    ledgerPurpose: "shooting",
    name: "12番",
    permitPurpose: "標的射撃",
    grantedOn: `${year}-01-10`,
    expiresOn: `${year}-12-01`,
    quantity: 500,
    memo: null,
    returnedOn: null,
    createdAt: new Date("2026-01-10T00:00:00Z"),
    updatedAt: new Date("2026-01-10T00:00:00Z"),
  };
  const workspace = buildTestWorkspace({
    entries: filterEntries,
    permits: [permit],
    permitEvents: [
      {
        id: "grant",
        userId: "user-1",
        permitId: permit.id,
        purpose: "shooting",
        eventKind: "grant",
        occurredOn: permit.grantedOn,
        quantity: permit.quantity,
        memo: null,
        createdAt: permit.createdAt,
        updatedAt: permit.updatedAt,
      },
    ],
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-13T03:00:00Z"));
    vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => {}));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** 行 ID ごとの「種類別残・総残数・許可残数」 */
  function balancesById() {
    return Object.fromEntries(
      [...screen.getByRole("table").querySelectorAll("tr[data-ledger-entry-id]")].map((row) => [
        row.getAttribute("data-ledger-entry-id"),
        [...row.querySelectorAll("td")].slice(4, 7).map((cell) => cell.textContent),
      ]),
    );
  }

  const chip = (name: string) => screen.getByRole("button", { name });
  const search = (value: string) =>
    fireEvent.change(screen.getByRole("searchbox"), { target: { value } });

  it("行を絞っても、残っている行の種類別残・総残数・許可残数は絞る前と同じ", () => {
    renderLedgerView({ search: "?purpose=shooting", workspace });
    const unfiltered = balancesById();
    expect(unfiltered["shoot-2"]).toEqual(["70個", "110個", "—"]);
    expect(unfiltered["buy-slug"]).toEqual(["50個", "150個", "450個"]);

    for (const [filter, ids] of [
      [() => fireEvent.click(chip("消費")), ["shoot-1", "shoot-slug", "shoot-2"]],
      [() => fireEvent.click(chip("譲受")), ["buy-slug"]],
      [() => fireEvent.click(chip("その他")), ["opening", "discard"]],
    ] as const) {
      filter();
      expect(shownEntryIds()).toEqual(ids);
      expect(balancesById()).toEqual(Object.fromEntries(ids.map((id) => [id, unfiltered[id]])));
    }
  });

  it.each([
    ["弾種", "すらっぐ", ["buy-slug", "shoot-slug"]],
    ["場所", "千葉", ["shoot-1", "shoot-2"]],
    ["相手方", "かくう銃砲", ["buy-slug"]],
    ["銃", "上下二連", ["shoot-1"]],
    ["摘要", "湿気", ["discard"]],
  ])("%s の文字で絞り込める", (_, query, ids) => {
    renderLedgerView({ search: "?purpose=shooting", workspace });

    search(query);

    expect(shownEntryIds()).toEqual(ids);
  });

  it("区分と文字を合わせて絞り、件数と受入・払出の合計を出し、解除で全行に戻す", () => {
    renderLedgerView({ search: "?purpose=shooting", workspace });
    expect(screen.queryByRole("button", { name: "絞り込みを解除" })).toBeNull();

    search("スラッグ");
    expect(screen.getByRole("status")).toHaveTextContent("2件受入 +50個払出 −10個");
    fireEvent.click(chip("消費"));
    expect(screen.getByRole("status")).toHaveTextContent("1件払出 −10個");

    fireEvent.click(screen.getByRole("button", { name: "絞り込みを解除" }));
    expect(shownEntryIds()).toHaveLength(filterEntries.length);
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(chip("すべて")).toHaveAttribute("aria-pressed", "true");
  });

  it("一致する行がなければ、記録がない年と区別して知らせる", () => {
    renderLedgerView({ search: "?purpose=shooting", workspace });

    search("存在しない場所");

    expect(screen.getByText("条件に合う記録はありません。")).toBeInTheDocument();
    expect(screen.queryByText(/の記録はまだありません/)).toBeNull();
  });

  it("記録のない年・用途では絞り込みを出さない", () => {
    renderLedgerView({ search: "?purpose=hunting", workspace });

    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.getByText("狩猟用の記録はまだありません。")).toBeInTheDocument();
  });

  it("絞り込みで隠れた同じ日の行も含めて、並び替えられるかを決める", () => {
    renderLedgerView({ search: "?purpose=shooting", workspace });

    search("スラッグ");
    fireEvent.click(within(screen.getByRole("table")).getByText("2026/03/01"));

    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByRole("button", { name: /上へ/ })).toBeEnabled();
    expect(within(sheet).getByRole("button", { name: /下へ/ })).toBeEnabled();
  });
});
