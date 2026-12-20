import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AmmoLedgerOptimisticNavProvider } from "@/features/ammo-ledger/components/ammo-ledger-optimistic-nav/ammo-ledger-optimistic-nav";
import { AmmoLedgerSwrProvider } from "@/features/ammo-ledger/workspace/ammo-ledger-swr-provider/ammo-ledger-swr-provider";
import {
  buildTestEntry,
  buildTestWorkspace,
  testAmmoType,
  testGun,
} from "@/features/ammo-ledger/workspace/build-test-workspace/build-test-workspace";
import { formatIsoDateForDisplay } from "@/lib/date/format-iso-date-for-display";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";
import { BulkEntryForm } from "./bulk-entry-form";

const { retry } = vi.hoisted(() => ({ retry: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/lab/ammo-ledger/bulk/new",
}));
vi.mock("@/features/ammo-ledger/catalog/use-master-picker-data/use-master-picker-data", () => ({
  useMasterPickerData: () => ({
    pickerData: undefined,
    isLoading: false,
    error: new Error("一覧を取得できませんでした。再試行してください。"),
    retry,
  }),
}));
vi.mock("@/features/ammo-ledger/components/master-picker/master-picker", () => ({
  MasterPicker: () => null,
}));
vi.mock(
  "@/features/ammo-ledger/transactions/create-bulk-transactions/create-bulk-transactions-action",
  () => ({ createBulkTransactionsAction: vi.fn() }),
);

describe("BulkEntryForm", () => {
  it("購入先の一覧を取得できなくても入力を始められ、再試行できる", () => {
    render(
      <AmmoLedgerOptimisticNavProvider>
        <AmmoLedgerSwrProvider>
          <BulkEntryForm guns={[]} ammoTypes={[]} stockByAmmoTypeId={{}} />
        </AmmoLedgerSwrProvider>
      </AmmoLedgerOptimisticNavProvider>,
    );

    expect(screen.queryByText("読み込み中…")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("譲受の相手方は手入力になります");
    expect(screen.getAllByLabelText("小箱").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "再試行" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("行ごとの数量欄を、それぞれのラベルで操作できる", () => {
    render(
      <AmmoLedgerOptimisticNavProvider>
        <AmmoLedgerSwrProvider>
          <BulkEntryForm guns={[]} ammoTypes={[]} stockByAmmoTypeId={{}} />
        </AmmoLedgerSwrProvider>
      </AmmoLedgerOptimisticNavProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "+ 消費を追加" }));
    const [firstRow, secondRow] = screen.getAllByRole("article");
    fireEvent.change(within(secondRow).getByLabelText("小箱"), { target: { value: "3" } });

    expect(within(firstRow).getByLabelText("小箱")).toHaveValue(null);
    expect(within(secondRow).getByLabelText("小箱")).toHaveValue(3);
  });

  it("最初の行は前回の消費、追加した行は直前の行の銃・弾・用途で始める", () => {
    render(
      <AmmoLedgerOptimisticNavProvider>
        <AmmoLedgerSwrProvider>
          <BulkEntryForm
            guns={[testGun]}
            ammoTypes={[testAmmoType]}
            stockByAmmoTypeId={{}}
            firstRowCarryOver={{ gunId: testGun.id, ammoTypeId: testAmmoType.id }}
          />
        </AmmoLedgerSwrProvider>
      </AmmoLedgerOptimisticNavProvider>,
    );

    const [firstRow] = screen.getAllByRole("article");
    expect(within(firstRow).getByLabelText("弾")).toHaveValue(testAmmoType.id);
    fireEvent.change(within(firstRow).getByLabelText("用途区分"), {
      target: { value: "hunting" },
    });
    fireEvent.click(screen.getByRole("button", { name: "+ 消費を追加" }));

    const secondRow = screen.getAllByRole("article")[1];
    expect(within(secondRow).getByLabelText("銃")).toHaveValue(testGun.id);
    expect(within(secondRow).getByLabelText("弾")).toHaveValue(testAmmoType.id);
    expect(within(secondRow).getByLabelText("用途区分")).toHaveValue("hunting");
  });

  it("既存の消費と入力中の全行を日付・区分ごとに合算し、1日の上限を超えると警告する。超えても保存できる", () => {
    const today = getTokyoIsoDate();
    render(
      <AmmoLedgerOptimisticNavProvider>
        <AmmoLedgerSwrProvider
          initialWorkspace={{
            ownerName: "テスト利用者",
            workspace: buildTestWorkspace({
              entries: [
                buildTestEntry({
                  id: "same-day",
                  category: "consume",
                  occurredOn: today,
                  quantity: 300,
                }),
              ],
            }),
          }}
        >
          <BulkEntryForm
            guns={[testGun]}
            ammoTypes={[testAmmoType]}
            stockByAmmoTypeId={{ [testAmmoType.id]: 1000 }}
            firstRowCarryOver={{ gunId: testGun.id, ammoTypeId: testAmmoType.id }}
          />
        </AmmoLedgerSwrProvider>
      </AmmoLedgerOptimisticNavProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "+ 消費を追加" }));
    const [firstRow, secondRow] = screen.getAllByRole("article");
    fireEvent.change(within(firstRow).getByLabelText("バラ（±）"), { target: { value: "50" } });
    fireEvent.change(within(secondRow).getByLabelText("バラ（±）"), { target: { value: "50" } });
    expect(screen.queryByText(/1日400個まで/)).not.toBeInTheDocument();

    fireEvent.change(within(secondRow).getByLabelText("バラ（±）"), { target: { value: "51" } });

    expect(
      screen.getByText(
        `消費許可なしで消費できるのは、射撃場での射的練習で1日400個までです（${formatIsoDateForDisplay({ value: today })}：記録済み 300個 → 記録後 401個）`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "2件をまとめて保存" })).toBeEnabled();
  });
});
