import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AmmoLedgerHomeView } from "@/features/ammo-ledger/components/ammo-ledger-home-view/ammo-ledger-home-view";
import { AmmoLedgerOptimisticNavProvider } from "@/features/ammo-ledger/components/ammo-ledger-optimistic-nav/ammo-ledger-optimistic-nav";
import { PendingLedgerChangeAlerts } from "@/features/ammo-ledger/components/pending-ledger-change-alerts/pending-ledger-change-alerts";
import { createTransactionAction } from "@/features/ammo-ledger/transactions/create-transaction/create-transaction-action";
import { AmmoLedgerSwrProvider } from "@/features/ammo-ledger/workspace/ammo-ledger-swr-provider/ammo-ledger-swr-provider";
import type {
  AmmoLedgerWorkspace,
  LedgerEntryRow,
} from "@/features/ammo-ledger/workspace/ammo-ledger-workspace-types";
import {
  buildTestEntry,
  buildTestWorkspace,
  testAmmoType,
  testGun,
  testRange,
} from "@/features/ammo-ledger/workspace/build-test-workspace/build-test-workspace";
import { useAmmoLedgerWorkspace } from "@/features/ammo-ledger/workspace/use-ammo-ledger-workspace/use-ammo-ledger-workspace";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/lab/ammo-ledger",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/features/ammo-ledger/transactions/create-transaction/create-transaction-action", () => ({
  createTransactionAction: vi.fn(),
}));
vi.mock("@/features/ammo-ledger/transactions/update-transaction/update-transaction-action", () => ({
  updateTransactionAction: vi.fn(),
}));

const rangeLocation = `${testRange.name} ${testRange.address}`;

const previousConsume = {
  id: "previous-consume",
  category: "consume",
  occurredOn: "2026-10-01",
  quantity: 25,
  gunId: testGun.id,
  location: rangeLocation,
  recordedAtRange: true,
  rangeId: testRange.id,
};

function workspaceWith({
  stock = 300,
  consume = {},
  ...overrides
}: {
  stock?: number;
  consume?: Partial<LedgerEntryRow>;
} & Partial<AmmoLedgerWorkspace> = {}) {
  const purpose = consume.purpose ?? "shooting";
  return buildTestWorkspace({
    entries: [
      buildTestEntry({
        id: "opening",
        category: "carryover",
        occurredOn: "2026-01-01",
        quantity: stock + 25,
        purpose,
      }),
      buildTestEntry({ ...previousConsume, ...consume }),
    ],
    ranges: [testRange],
    ...overrides,
  });
}

/** 保存待ちの記録を含む、画面に出す帳簿の場所 */
function LedgerLocations() {
  const { workspace } = useAmmoLedgerWorkspace();
  return workspace?.entries.map((entry) => (
    <p key={entry.id} data-testid={`location-${entry.id}`}>
      {entry.location}
    </p>
  ));
}

function renderHome({ workspace }: { workspace: AmmoLedgerWorkspace }) {
  render(
    <AmmoLedgerOptimisticNavProvider>
      <AmmoLedgerSwrProvider initialWorkspace={{ ownerName: "架空 太郎", workspace }}>
        <PendingLedgerChangeAlerts />
        <AmmoLedgerHomeView />
        <LedgerLocations />
      </AmmoLedgerSwrProvider>
    </AmmoLedgerOptimisticNavProvider>,
  );
}

function getCard() {
  return screen.getByRole("region", { name: "前回の条件ですぐ消費" });
}

function preset(name: string) {
  return within(getCard()).getByRole("button", { name });
}

describe("ホームの「前回の条件ですぐ消費」", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, "", "/lab/ammo-ledger");
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => {}));
    vi.mocked(createTransactionAction).mockReturnValue(new Promise(() => {}));
    vi.useFakeTimers({ toFake: ["Date"] });
    // 日本時間では 10/14 の朝。UTC の日付（10/13）で記録しないことも確かめる。
    vi.setSystemTime(new Date("2026-10-13T22:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("前回の弾・用途の残数・銃・場所と、箱単位の候補を出す", () => {
    renderHome({ workspace: workspaceWith() });

    expect(getCard()).toHaveTextContent(testAmmoType.name);
    expect(getCard()).toHaveTextContent("射撃用の残300個");
    expect(getCard()).toHaveTextContent(testGun.name);
    expect(getCard()).toHaveTextContent(rangeLocation);
    for (const name of ["1箱（25発）", "2箱（50発）", "4箱（100発）"]) {
      expect(preset(name)).toBeEnabled();
    }
  });

  it("箱数を選んだだけでは保存せず、確認を押すと今日の消費として1回だけ保存して帳簿へ移る", async () => {
    renderHome({ workspace: workspaceWith() });

    fireEvent.click(preset("2箱（50発）"));
    expect(createTransactionAction).not.toHaveBeenCalled();
    expect(preset("2箱（50発）")).toHaveAttribute("aria-pressed", "true");
    expect(getCard()).toHaveTextContent("今日（2026/10/14）の消費");
    expect(getCard()).toHaveTextContent("射撃用の残300個 → 記録後 250個");

    const confirm = preset("2箱（50発）を消費として保存");
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await act(async () => {});

    expect(createTransactionAction).toHaveBeenCalledTimes(1);
    expect(createTransactionAction).toHaveBeenCalledWith({
      inputKind: "consume",
      occurredOn: "2026-10-14",
      purpose: "shooting",
      ammoTypeId: testAmmoType.id,
      gunId: testGun.id,
      rangeId: testRange.id,
      outerBoxCount: 0,
      boxCount: 2,
      looseRounds: 0,
      ledgerEntryId: expect.any(String),
    });
    const saved = vi.mocked(createTransactionAction).mock.calls[0][0] as { ledgerEntryId: string };
    expect(window.location.pathname).toBe("/lab/ammo-ledger/ledger");
    expect(new URLSearchParams(window.location.search).get("entry")).toBe(saved.ledgerEntryId);
  });

  it("「やめる」で確認を閉じ、何も保存しない", () => {
    renderHome({ workspace: workspaceWith() });

    fireEvent.click(preset("1箱（25発）"));
    fireEvent.click(preset("やめる"));

    expect(within(getCard()).queryByRole("button", { name: /を消費として保存/ })).toBeNull();
    expect(createTransactionAction).not.toHaveBeenCalled();
  });

  it("前回の消費のあとで射撃場の名称と住所を変えたら、変更後の表記で確認し、帳簿にも同じ表記を先行表示する", async () => {
    const renamed = { ...testRange, name: "改名後の射撃場", address: "千葉県テスト市9-9" };
    renderHome({ workspace: workspaceWith({ ranges: [renamed] }) });

    expect(getCard()).toHaveTextContent("改名後の射撃場 千葉県テスト市9-9");
    expect(getCard()).not.toHaveTextContent(rangeLocation);
    fireEvent.click(preset("1箱（25発）"));
    await act(async () => fireEvent.click(preset("1箱（25発）を消費として保存")));

    const saved = vi.mocked(createTransactionAction).mock.calls[0][0] as {
      rangeId: string;
      ledgerEntryId: string;
    };
    expect(saved.rangeId).toBe(testRange.id);
    expect(screen.getByTestId(`location-${saved.ledgerEntryId}`)).toHaveTextContent(
      "改名後の射撃場 千葉県テスト市9-9",
    );
  });

  it.each([
    "hunting",
    "pest_control",
  ] as const)("射撃場で %s 用の弾を消費した前回と同じ射撃場で記録でき、1日の上限は射撃場の400個で確かめる", async (purpose) => {
    renderHome({
      workspace: workspaceWith({
        stock: 700,
        consume: { purpose, occurredOn: "2026-10-14", quantity: 325 },
      }),
    });

    fireEvent.click(preset("2箱（50発）"));
    expect(getCard()).not.toHaveTextContent("個までです");
    fireEvent.click(preset("4箱（100発）"));
    expect(getCard()).toHaveTextContent("射撃場での射的練習で1日400個までです");
    await act(async () => fireEvent.click(preset("4箱（100発）を消費として保存")));

    const payload = vi.mocked(createTransactionAction).mock.calls[0][0];
    expect(payload).toMatchObject({ purpose, rangeId: testRange.id });
    expect(payload).not.toHaveProperty("location");
  });

  it("用途の残数を超える箱数は選べない", () => {
    renderHome({ workspace: workspaceWith({ stock: 60 }) });

    expect(preset("1箱（25発）")).toBeEnabled();
    expect(preset("2箱（50発）")).toBeEnabled();
    expect(preset("4箱（100発）")).toBeDisabled();
  });

  it("今日まで帳簿を確定済みなら、どの箱数も選べず理由を示す", () => {
    renderHome({
      workspace: workspaceWith({ lockState: { isLocked: true, lockedThrough: "2026-10-31" } }),
    });

    expect(preset("1箱（25発）")).toBeDisabled();
    expect(preset("4箱（100発）")).toBeDisabled();
    expect(getCard()).toHaveTextContent("2026年10月31日までの帳簿はロックされています");
  });

  it("無許可で消費できる1日の上限を超える箱数を選ぶと知らせるが、保存は止めない", () => {
    renderHome({
      workspace: workspaceWith({
        stock: 700,
        consume: { occurredOn: "2026-10-14", quantity: 325 },
      }),
    });

    fireEvent.click(preset("2箱（50発）"));
    expect(getCard()).not.toHaveTextContent("1日400個までです");
    fireEvent.click(preset("4箱（100発）"));
    expect(getCard()).toHaveTextContent("1日400個までです（この日 325個 → 記録後 425個）");
    expect(preset("4箱（100発）を消費として保存")).toBeEnabled();
  });

  it.each<[string, Parameters<typeof workspaceWith>[0]]>([
    ["用途の残数がない", { stock: 0 }],
    ["前回の銃を削除した", { consume: { gunId: "deleted-gun" } }],
    ["前回の弾を削除した", { consume: { ammoTypeId: null } }],
    ["前回の射撃場を削除した", { consume: { rangeId: null, recordedAtRange: false } }],
    [
      "狩猟用の弾を消費した前回の射撃場を削除した",
      { consume: { purpose: "hunting", rangeId: null, recordedAtRange: false } },
    ],
    [
      "駆除用の弾を消費した前回の射撃場を削除した",
      { consume: { purpose: "pest_control", rangeId: null, recordedAtRange: false } },
    ],
    ["前回の射撃場が今の登録にない", { ranges: [] }],
    [
      "前回の場所が手入力の狩猟場所",
      {
        consume: {
          purpose: "hunting",
          location: "架空村 メッシュ1234",
          rangeId: null,
          recordedAtRange: false,
        },
      },
    ],
  ])("%sときは出さない", (_, options) => {
    renderHome({ workspace: workspaceWith(options) });

    expect(screen.queryByRole("region", { name: "前回の条件ですぐ消費" })).toBeNull();
    expect(screen.getByRole("link", { name: /消費した/ })).toBeVisible();
  });

  it("保存できなかったときは、消費の入力画面に戻るリンクを出す", async () => {
    vi.mocked(createTransactionAction).mockResolvedValue({ ok: false, error: "残数が不足します" });
    renderHome({ workspace: workspaceWith() });

    fireEvent.click(preset("1箱（25発）"));
    await act(async () => fireEvent.click(preset("1箱（25発）を消費として保存")));

    await waitFor(() =>
      expect(screen.getByRole("link", { name: "入力に戻る" })).toHaveAttribute(
        "href",
        expect.stringMatching(/^\/lab\/ammo-ledger\/consume\/new\?restore=/),
      ),
    );
  });
});
