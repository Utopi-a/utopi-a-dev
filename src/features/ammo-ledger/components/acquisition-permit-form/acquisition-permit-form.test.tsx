import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AmmoLedgerOptimisticNavProvider } from "@/features/ammo-ledger/components/ammo-ledger-optimistic-nav/ammo-ledger-optimistic-nav";
import { AcquisitionPermitForm } from "./acquisition-permit-form";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/lab/ammo-ledger/permits/new",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock(
  "@/features/ammo-ledger/permit/create-acquisition-permit/create-acquisition-permit-action",
  () => ({ createAcquisitionPermitAction: vi.fn() }),
);

describe("AcquisitionPermitForm", () => {
  it("付与日を消しても画面が落ちず、有効期限は残る", () => {
    render(
      <AmmoLedgerOptimisticNavProvider>
        <AcquisitionPermitForm />
      </AmmoLedgerOptimisticNavProvider>,
    );
    const expiresOnBefore = (screen.getByLabelText("有効期限") as HTMLInputElement).value;
    const grantedOnPicker = screen
      .getByLabelText("付与日")
      .parentElement?.querySelector('input[type="date"]') as HTMLInputElement;

    fireEvent.change(grantedOnPicker, { target: { value: "" } });

    expect(screen.getByLabelText("付与日")).toHaveValue("");
    expect(screen.getByLabelText("有効期限")).toHaveValue(expiresOnBefore);
  });
});
