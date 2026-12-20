import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type {
  ammoAcquisitionPermit,
  ammoLedgerEntry,
  ammoPermitEvent,
} from "@/db/schema/ammo-ledger";
import { AcquisitionPermitList } from "./acquisition-permit-list";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock(
  "@/features/ammo-ledger/permit/delete-acquisition-permit/delete-acquisition-permit-action",
  () => ({ deleteAcquisitionPermitAction: vi.fn() }),
);
const { updateAcquisitionPermitReturnAction } = vi.hoisted(() => ({
  updateAcquisitionPermitReturnAction: vi.fn(async () => ({ ok: true as const })),
}));
vi.mock(
  "@/features/ammo-ledger/permit/update-acquisition-permit-return/update-acquisition-permit-return-action",
  () => ({ updateAcquisitionPermitReturnAction }),
);

const createdAt = new Date("2026-01-01T00:00:00Z");
const today = "2026-10-13";

type Permit = typeof ammoAcquisitionPermit.$inferSelect;
type PermitEvent = typeof ammoPermitEvent.$inferSelect;
type LedgerEntry = typeof ammoLedgerEntry.$inferSelect;

function buildPermit({
  id,
  name,
  grantedOn,
  expiresOn,
  quantity,
  ledgerPurpose = "shooting",
  kind = "permit",
  returnedOn = null,
}: Pick<Permit, "id" | "name" | "grantedOn" | "expiresOn" | "quantity"> &
  Partial<Pick<Permit, "ledgerPurpose" | "kind" | "returnedOn">>): Permit {
  return {
    id,
    userId: "user-1",
    kind,
    ledgerPurpose,
    name,
    permitPurpose: "標的射撃",
    grantedOn,
    expiresOn,
    quantity,
    memo: null,
    returnedOn,
    createdAt,
    updatedAt: createdAt,
  };
}

function buildPermitEvent({
  permit,
  eventKind,
  occurredOn,
  quantity,
}: {
  permit: Permit;
  eventKind: string;
  occurredOn: string;
  quantity: number;
}): PermitEvent {
  return {
    id: `${permit.id}-${eventKind}`,
    userId: "user-1",
    permitId: permit.id,
    purpose: permit.ledgerPurpose,
    eventKind,
    occurredOn,
    quantity,
    memo: null,
    createdAt,
    updatedAt: createdAt,
  };
}

// 許可の登録時と年初繰越の保存時に作られるイベント
function buildEventsFor({
  permit,
  openKind = "grant",
}: {
  permit: Permit;
  openKind?: "grant" | "carryover";
}): PermitEvent[] {
  return [
    buildPermitEvent({
      permit,
      eventKind: openKind,
      occurredOn: permit.grantedOn,
      quantity: permit.quantity,
    }),
    buildPermitEvent({ permit, eventKind: "expiry", occurredOn: permit.expiresOn, quantity: 0 }),
  ];
}

function acquire({
  id,
  occurredOn,
  quantity,
}: {
  id: string;
  occurredOn: string;
  quantity: number;
}): LedgerEntry {
  // 許可残数の計算に使う列だけ意味のある値にする
  return {
    id,
    occurredOn,
    quantity,
    category: "acquire",
    purpose: "shooting",
    dayOrder: 0,
    createdAt,
  } as LedgerEntry;
}

const expired = buildPermit({
  id: "expired",
  name: "昨年の許可",
  grantedOn: "2025-03-01",
  expiresOn: "2026-02-28",
  quantity: 500,
});
const carryover = buildPermit({
  id: "carryover",
  name: "繰越の許可",
  grantedOn: "2026-01-01",
  expiresOn: "2026-12-31",
  quantity: 200,
});
const hunting = buildPermit({
  id: "hunting",
  name: "狩猟の許可",
  grantedOn: "2026-01-15",
  expiresOn: "2026-11-30",
  quantity: 100,
  ledgerPurpose: "hunting",
});
const active = buildPermit({
  id: "active",
  name: "今年の許可",
  grantedOn: "2026-03-01",
  expiresOn: "2027-02-28",
  quantity: 500,
});
const upcoming = buildPermit({
  id: "upcoming",
  name: "次の許可",
  grantedOn: "2026-11-01",
  expiresOn: "2027-10-31",
  quantity: 400,
});

function renderList() {
  render(
    <AcquisitionPermitList
      permits={[expired, carryover, hunting, active, upcoming]}
      permitEvents={[
        ...buildEventsFor({ permit: expired }),
        ...buildEventsFor({ permit: carryover, openKind: "carryover" }),
        ...buildEventsFor({ permit: hunting }),
        ...buildEventsFor({ permit: active }),
        ...buildEventsFor({ permit: upcoming }),
      ]}
      ledgerEntries={[
        // 昨年の許可（期限 2/28）から差し引く
        acquire({ id: "e1", occurredOn: "2026-02-01", quantity: 200 }),
        // 期限の早い繰越の許可を使い切り、残りを今年の許可から差し引く
        acquire({ id: "e2", occurredOn: "2026-05-01", quantity: 400 }),
      ]}
      today={today}
    />,
  );
}

function findPermitRow({ name }: { name: string }) {
  const row = screen.getByText(new RegExp(name)).closest("li");
  if (!row) {
    throw new Error(`${name}の行が見つかりません`);
  }
  return row;
}

describe("AcquisitionPermitList", () => {
  it("有効な許可は用途ごとに差し引いた今日の残りを出す", () => {
    renderList();

    expect(findPermitRow({ name: "今年の許可" })).toHaveTextContent("残り 300個");
    // 射撃用の譲受は、有効期限の早い狩猟用の許可からは差し引かない
    expect(findPermitRow({ name: "狩猟の許可" })).toHaveTextContent("残り 100個");
    expect(findPermitRow({ name: "次の許可" })).toHaveTextContent("開始前");
  });

  it("有効 → 開始前の順に並べ、返納していない期限切れの許可だけを折りたたまず返納待ちに出す", () => {
    renderList();

    const awaitingReturn = screen.getByRole("region", { name: "返納待ち（1件）" });
    const currentRows = screen
      .getAllByRole("listitem")
      .filter((row) => !row.closest("details") && !awaitingReturn.contains(row));
    expect(currentRows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("狩猟の許可"),
      expect.stringContaining("今年の許可"),
      expect.stringContaining("次の許可"),
    ]);

    const expiredRow = within(awaitingReturn)
      .getByText(/昨年の許可/)
      .closest("li");
    expect(expiredRow).toHaveTextContent("期限切れ");
    expect(expiredRow).toBeVisible();
    // 譲受許可の返納は「速やかに」で、決まった期限はない
    expect(expiredRow).not.toHaveTextContent("返納期限");
    expect(within(awaitingReturn).getAllByRole("button", { name: "返納を記録" })).toHaveLength(1);
    // 有効な許可には返納の操作を出さない
    expect(
      within(findPermitRow({ name: "今年の許可" })).queryByRole("button", { name: /返納/ }),
    ).not.toBeInTheDocument();
  });

  it("使い切った許可は返納待ちに出さず、折りたたんだ終了した許可に返納の操作なしで出す", () => {
    renderList();

    expect(screen.getByText("終了した許可（1件）")).toBeInTheDocument();
    const usedUpRow = findPermitRow({ name: "繰越の許可" });
    expect(usedUpRow).toHaveTextContent("使い切り");
    expect(usedUpRow).not.toBeVisible();
    expect(within(usedUpRow).queryByRole("button", { name: /返納/ })).not.toBeInTheDocument();
  });

  it("返納を記録すると、今日を既定の返納日として保存する", async () => {
    const user = userEvent.setup();
    renderList();

    await user.click(
      within(findPermitRow({ name: "昨年の許可" })).getByRole("button", { name: "返納を記録" }),
    );
    const dialog = screen.getByRole("dialog", { name: "許可証の返納日" });
    expect(within(dialog).getByLabelText("返納日")).toHaveValue("2026/10/13");
    await user.click(within(dialog).getByRole("button", { name: "記録する" }));

    expect(updateAcquisitionPermitReturnAction).toHaveBeenCalledWith({
      id: "expired",
      returnedOn: today,
    });
  });

  it("返納済みの許可は折りたたんだ終了した許可に返納日つきで出し、返納を取り消せる", async () => {
    const user = userEvent.setup();
    const returned = buildPermit({
      id: "returned",
      name: "返納した許可",
      grantedOn: "2025-03-01",
      expiresOn: "2026-02-28",
      quantity: 500,
      returnedOn: "2026-03-05",
    });
    render(
      <AcquisitionPermitList
        permits={[returned]}
        permitEvents={buildEventsFor({ permit: returned })}
        ledgerEntries={[]}
        today={today}
      />,
    );

    expect(screen.queryByRole("region", { name: /返納待ち/ })).not.toBeInTheDocument();
    expect(screen.getByText("終了した許可（1件）")).toBeVisible();
    const row = findPermitRow({ name: "返納した許可" });
    expect(row).toHaveTextContent("期限切れ・返納済み 2026/03/05");
    expect(row).not.toBeVisible();

    await user.click(screen.getByText("終了した許可（1件）"));
    await user.click(within(row).getByRole("button", { name: "返納日を編集" }));
    const dialog = screen.getByRole("dialog", { name: "許可証の返納日" });
    expect(within(dialog).getByLabelText("返納日")).toHaveValue("2026/03/05");
    await user.click(within(dialog).getByRole("button", { name: "返納を取り消す" }));

    expect(updateAcquisitionPermitReturnAction).toHaveBeenCalledWith({
      id: "returned",
      returnedOn: null,
    });
  });

  it("返納を記録したあと帳簿の訂正で許可が有効に戻っても、返納を取り消せる", async () => {
    const user = userEvent.setup();
    const returned = buildPermit({
      id: "returned",
      name: "返納した許可",
      grantedOn: "2026-03-01",
      expiresOn: "2027-02-28",
      quantity: 500,
      returnedOn: "2026-10-12",
    });
    render(
      <AcquisitionPermitList
        permits={[returned]}
        permitEvents={buildEventsFor({ permit: returned })}
        ledgerEntries={[acquire({ id: "e1", occurredOn: "2026-05-01", quantity: 499 })]}
        today={today}
      />,
    );

    const row = findPermitRow({ name: "返納した許可" });
    expect(row).toHaveTextContent("残り 1個・返納済み 2026/10/12");
    await user.click(within(row).getByRole("button", { name: "返納日を編集" }));
    const dialog = screen.getByRole("dialog", { name: "許可証の返納日" });
    await user.click(within(dialog).getByRole("button", { name: "返納を取り消す" }));

    expect(updateAcquisitionPermitReturnAction).toHaveBeenCalledWith({
      id: "returned",
      returnedOn: null,
    });
  });

  it("期限切れの無許可譲受票は、期間満了から30日後の返納期限つきで返納待ちに出す", async () => {
    const user = userEvent.setup();
    const quota = buildPermit({
      id: "quota",
      name: "無許可譲受票",
      grantedOn: "2025-10-15",
      expiresOn: "2026-04-15",
      quantity: 300,
      ledgerPurpose: "hunting",
      kind: "unlicensed",
    });
    render(
      <AcquisitionPermitList
        permits={[quota]}
        permitEvents={buildEventsFor({ permit: quota })}
        ledgerEntries={[]}
        today={today}
      />,
    );

    const awaitingReturn = screen.getByRole("region", { name: "返納待ち（1件）" });
    const row = within(awaitingReturn)
      .getByText(/無許可譲受票/)
      .closest("li");
    if (!row) {
      throw new Error("無許可譲受票の行が見つかりません");
    }
    expect(row).toHaveTextContent("期限切れ・返納期限 2026/05/15");
    await user.click(within(row).getByRole("button", { name: "返納を記録" }));
    const dialog = screen.getByRole("dialog", { name: "無許可譲受票の返納日" });
    await user.click(within(dialog).getByRole("button", { name: "記録する" }));

    expect(updateAcquisitionPermitReturnAction).toHaveBeenCalledWith({
      id: "quota",
      returnedOn: today,
    });
  });

  it("使い切った無許可譲受票は返納待ちに出さず、返納の操作を出さない", () => {
    const quota = buildPermit({
      id: "quota",
      name: "無許可譲受票",
      grantedOn: "2025-10-15",
      expiresOn: "2026-04-15",
      quantity: 300,
      ledgerPurpose: "hunting",
      kind: "unlicensed",
    });
    render(
      <AcquisitionPermitList
        permits={[quota]}
        permitEvents={buildEventsFor({ permit: quota })}
        ledgerEntries={[
          { ...acquire({ id: "e1", occurredOn: "2025-11-01", quantity: 300 }), purpose: "hunting" },
        ]}
        today={today}
      />,
    );

    expect(screen.queryByRole("region", { name: /返納待ち/ })).not.toBeInTheDocument();
    expect(screen.getByText("終了した許可（1件）")).toBeInTheDocument();
    const row = findPermitRow({ name: "無許可譲受票" });
    expect(row).toHaveTextContent("使い切り");
    expect(row).not.toHaveTextContent("返納期限");
    expect(within(row).queryByRole("button", { name: /返納/ })).not.toBeInTheDocument();
  });

  it("有効期限までに使い切った許可は、期限後も期限切れではなく使い切りと出す", () => {
    const usedUp = buildPermit({
      id: "used-up",
      name: "使い切った許可",
      grantedOn: "2026-01-01",
      expiresOn: "2026-12-15",
      quantity: 4500,
    });
    render(
      <AcquisitionPermitList
        permits={[usedUp]}
        permitEvents={buildEventsFor({ permit: usedUp, openKind: "carryover" })}
        ledgerEntries={[
          acquire({ id: "e1", occurredOn: "2026-05-01", quantity: 3000 }),
          acquire({ id: "e2", occurredOn: "2026-09-27", quantity: 1500 }),
        ]}
        today="2026-12-18"
      />,
    );

    const row = findPermitRow({ name: "使い切った許可" });
    expect(row).toHaveTextContent("使い切り");
    expect(row).not.toHaveTextContent("期限切れ");
  });

  it("年初繰越から作った許可にだけ年初繰越の印を付ける", () => {
    renderList();

    expect(findPermitRow({ name: "繰越の許可" })).toHaveTextContent("年初繰越");
    expect(findPermitRow({ name: "今年の許可" })).not.toHaveTextContent("年初繰越");
  });

  it("許可が1件もなければ未登録と表示する", () => {
    render(
      <AcquisitionPermitList permits={[]} permitEvents={[]} ledgerEntries={[]} today={today} />,
    );

    expect(screen.getByText("まだ登録がありません。")).toBeInTheDocument();
  });
});
