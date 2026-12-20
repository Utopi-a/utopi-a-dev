import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HomeStorageWarning } from "./home-storage-warning";

describe("HomeStorageWarning", () => {
  it("過去の超過は最後に超えた日を示し、超えても問題ないとは読めない案内にする", () => {
    render(<HomeStorageWarning currentStock={700} peakStock={900} lastExceededOn="2026-02-01" />);

    expect(
      screen.getByText(/上限（800個）を超えた時期があります（最後は 2026\/02\/01）。/),
    ).toBeVisible();
    expect(screen.queryByText(/目安/)).not.toBeInTheDocument();
    expect(screen.queryByText(/問題ありません/)).not.toBeInTheDocument();
  });

  it("いま超えているときは、800個以下に戻す方法（消費か、保管委託を交付として記録）を示す", () => {
    render(<HomeStorageWarning currentStock={900} peakStock={900} />);

    expect(screen.getByText(/自宅保管の上限（800個）を超えています。/)).toBeVisible();
    expect(
      screen.getByText(/消費するか、銃砲店への保管委託（交付として記録）で800個以下にしてください/),
    ).toBeVisible();
  });
});
