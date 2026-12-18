import type { ReactNode } from "react";
import { AmmoLedgerOptimisticNavProvider } from "@/features/ammo-ledger/components/ammo-ledger-optimistic-nav/ammo-ledger-optimistic-nav";
import { AmmoLedgerSwrProvider } from "@/features/ammo-ledger/workspace/ammo-ledger-swr-provider/ammo-ledger-swr-provider";
import type { AmmoLedgerWorkspacePayload } from "@/features/ammo-ledger/workspace/ammo-ledger-workspace-payload/ammo-ledger-workspace-payload";

function render(
  ui: ReactNode,
  { initialWorkspace }: { initialWorkspace?: AmmoLedgerWorkspacePayload } = {},
) {
  return renderBase(
    <AmmoLedgerOptimisticNavProvider>
      <AmmoLedgerSwrProvider initialWorkspace={initialWorkspace}>{ui}</AmmoLedgerSwrProvider>
    </AmmoLedgerOptimisticNavProvider>,
  );
}

import { fireEvent, render as renderBase, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  buildTestEntry,
  buildTestWorkspace,
} from "@/features/ammo-ledger/workspace/build-test-workspace/build-test-workspace";
import { AcquireForm } from "./acquire-form";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/lab/ammo-ledger/consume/new",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/features/ammo-ledger/catalog/use-master-picker-data/use-master-picker-data", () => ({
  useMasterPickerData: () => ({ pickerData: undefined }),
}));

vi.mock("@/features/ammo-ledger/components/field-select", () => ({
  FieldSelect: ({
    id,
    label,
    value,
    onChange,
    options,
  }: {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
  }) => (
    <label htmlFor={id}>
      {label}
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">選択</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  ),
}));

vi.mock("@/features/ammo-ledger/components/master-picker/master-picker", () => ({
  MasterPicker: () => null,
}));

vi.mock("@/features/ammo-ledger/components/packaging-fields/packaging-fields", () => ({
  PackagingFields: () => null,
}));

vi.mock("@/features/ammo-ledger/feedback/show-ammo-ledger-toast/show-ammo-ledger-toast", () => ({
  showAmmoLedgerToast: vi.fn(),
}));

vi.mock("@/features/ammo-ledger/transactions/create-transaction/create-transaction-action", () => ({
  createTransactionAction: vi.fn(),
}));

vi.mock("@/features/ammo-ledger/transactions/update-transaction/update-transaction-action", () => ({
  updateTransactionAction: vi.fn(),
}));

const huntingAmmoType = {
  id: "ammo-hunting",
  userId: "user-1",
  name: "12番 散弾 7.5号",
  caliber: "12番",
  cartridgeType: "shotgun_shot",
  classificationConfirmedAt: new Date("2026-01-01T00:00:00Z"),
  gaugeNumber: "7.5号",
  roundsPerBox: 25,
  defaultPurpose: "hunting",
  memo: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const permits = [
  {
    id: "permit-hunting",
    userId: "user-1",
    kind: "permit",
    ledgerPurpose: "hunting",
    name: "12番",
    permitPurpose: "狩猟",
    grantedOn: "2026-01-01",
    expiresOn: "2026-02-15",
    quantity: 250,
    memo: null,
    returnedOn: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  },
  {
    id: "permit-shooting",
    userId: "user-1",
    kind: "permit",
    ledgerPurpose: "shooting",
    name: "12番",
    permitPurpose: "射撃",
    grantedOn: "2026-01-01",
    expiresOn: "2026-12-15",
    quantity: 4500,
    memo: null,
    returnedOn: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  },
];

const unlicensedQuota = {
  id: "quota-hunting",
  userId: "user-1",
  kind: "unlicensed",
  ledgerPurpose: "hunting",
  name: "無許可譲受",
  permitPurpose: "狩猟（鳥獣の捕獲）",
  grantedOn: "2026-10-15",
  expiresOn: "2027-04-15",
  quantity: 300,
  memo: null,
  returnedOn: null,
  createdAt: new Date("2026-10-15T00:00:00Z"),
  updatedAt: new Date("2026-10-15T00:00:00Z"),
};

const rifleAmmoType = {
  ...huntingAmmoType,
  id: "ammo-rifle",
  name: ".308 Win",
  caliber: ".308",
  cartridgeType: "rifle",
  gaugeNumber: null,
  roundsPerBox: 20,
};

function buildPermitEvent({
  permitId,
  occurredOn,
  quantity,
}: {
  permitId: string;
  occurredOn: string;
  quantity: number;
}) {
  return {
    id: `grant-${permitId}`,
    userId: "user-1",
    permitId,
    purpose: "hunting",
    eventKind: "grant",
    occurredOn,
    quantity,
    memo: null,
    createdAt: new Date(`${occurredOn}T00:00:00Z`),
    updatedAt: new Date(`${occurredOn}T00:00:00Z`),
  };
}

describe("AcquireForm", () => {
  it("弾種の既定用途に有効な許可がなければ警告し、射撃用へ直すと警告を消す", () => {
    render(
      <AcquireForm
        ammoTypes={[huntingAmmoType]}
        stockByAmmoTypeId={{}}
        permits={permits}
        initialValues={{ occurredOn: "2026-08-08" }}
      />,
    );

    fireEvent.change(screen.getByLabelText("弾"), { target: { value: "ammo-hunting" } });

    expect(screen.getByLabelText("用途区分")).toHaveValue("hunting");
    expect(
      screen.getByText(
        "この譲受日に有効な狩猟用の譲受許可も、無許可譲受の枠もありません。用途または許可期間を確認してください。",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "譲受許可を登録・確認する" })).toHaveAttribute(
      "href",
      "/lab/ammo-ledger/settings/permits",
    );
    expect(
      screen.getByRole("link", { name: "狩猟者登録で無許可譲受の枠を登録する" }),
    ).toHaveAttribute("href", "/lab/ammo-ledger/settings/permits#unlicensed");

    fireEvent.change(screen.getByLabelText("用途区分"), { target: { value: "shooting" } });

    expect(screen.queryByText(/この譲受日に有効な狩猟用/)).not.toBeInTheDocument();
  });

  it("譲受日・用途の許可残と記録後の残数を示し、許可数を超えると警告する", () => {
    const permitEvents = [
      {
        id: "grant",
        userId: "user-1",
        permitId: "permit-shooting",
        purpose: "shooting",
        eventKind: "grant",
        occurredOn: "2026-01-01",
        quantity: 100,
        memo: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-01T00:00:00Z"),
      },
    ];
    const initialWorkspace = {
      ownerName: "テスト利用者",
      workspace: buildTestWorkspace({
        entries: [
          buildTestEntry({
            id: "acquire-1",
            category: "acquire",
            occurredOn: "2026-03-01",
            quantity: 50,
          }),
        ],
        permitEvents,
      }),
    };
    const { unmount } = render(
      <AcquireForm
        ammoTypes={[huntingAmmoType]}
        stockByAmmoTypeId={{}}
        permits={permits}
        initialValues={{
          occurredOn: "2026-08-08",
          purpose: "shooting",
          ammoTypeId: "ammo-hunting",
          boxCount: 1,
        }}
      />,
      { initialWorkspace },
    );
    expect(screen.getByText("許可残 50個 → 記録後 25個")).toBeInTheDocument();
    unmount();

    render(
      <AcquireForm
        ammoTypes={[huntingAmmoType]}
        stockByAmmoTypeId={{}}
        permits={permits}
        initialValues={{
          occurredOn: "2026-08-08",
          purpose: "shooting",
          ammoTypeId: "ammo-hunting",
          boxCount: 3,
        }}
      />,
      { initialWorkspace },
    );
    expect(
      screen.getByText("許可残 50個 → 記録後 -25個（許可数を超えています）"),
    ).toBeInTheDocument();
  });

  it("狩猟者登録の無許可譲受の枠だけで保存でき、残りを無許可譲受の上限として示す", () => {
    const initialWorkspace = {
      ownerName: "テスト利用者",
      workspace: buildTestWorkspace({
        entries: [],
        permitEvents: [
          buildPermitEvent({
            permitId: unlicensedQuota.id,
            occurredOn: unlicensedQuota.grantedOn,
            quantity: 300,
          }),
        ],
      }),
    };
    render(
      <AcquireForm
        ammoTypes={[huntingAmmoType]}
        stockByAmmoTypeId={{}}
        permits={[unlicensedQuota]}
        initialValues={{
          occurredOn: "2026-11-10",
          purpose: "hunting",
          ammoTypeId: "ammo-hunting",
          boxCount: 1,
        }}
      />,
      { initialWorkspace },
    );

    expect(screen.queryByText(/この譲受日に有効な/)).not.toBeInTheDocument();
    expect(screen.getByText("無許可譲受の残り 300個 → 記録後 275個")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();
  });

  it("無許可譲受でライフル実包が期間中50個を超えると警告する", () => {
    const initialWorkspace = {
      ownerName: "テスト利用者",
      workspace: buildTestWorkspace({
        entries: [
          buildTestEntry({
            id: "rifle-1",
            category: "acquire",
            purpose: "hunting",
            occurredOn: "2026-11-01",
            quantity: 40,
            ammoCartridgeType: "rifle",
          }),
        ],
        permitEvents: [
          buildPermitEvent({
            permitId: unlicensedQuota.id,
            occurredOn: unlicensedQuota.grantedOn,
            quantity: 300,
          }),
        ],
      }),
    };
    render(
      <AcquireForm
        ammoTypes={[rifleAmmoType]}
        stockByAmmoTypeId={{}}
        permits={[unlicensedQuota]}
        initialValues={{
          occurredOn: "2026-11-10",
          purpose: "hunting",
          ammoTypeId: rifleAmmoType.id,
          boxCount: 1,
        }}
      />,
      { initialWorkspace },
    );

    expect(
      screen.getByText(
        "無許可で譲り受けられるライフル実包は50個までです（この期間 40個 → 記録後 60個）",
      ),
    ).toBeInTheDocument();
    // 上限を超えても実際の譲受は記録できるよう、保存は止めない。
    expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();
  });

  it("編集では弾を選び直しても元の用途を保つ", () => {
    render(
      <AcquireForm
        ammoTypes={[huntingAmmoType]}
        stockByAmmoTypeId={{}}
        permits={permits}
        ledgerEntryId="ledger-entry-1"
        initialValues={{ occurredOn: "2026-08-08", purpose: "shooting", ammoTypeId: "" }}
      />,
    );

    fireEvent.change(screen.getByLabelText("弾"), { target: { value: "ammo-hunting" } });

    expect(screen.getByLabelText("用途区分")).toHaveValue("shooting");
  });
});
