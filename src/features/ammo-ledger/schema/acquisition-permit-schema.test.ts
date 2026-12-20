import { describe, expect, it } from "vitest";
import { acquisitionPermitInputSchema } from "./acquisition-permit-schema";

function parsePermit({ grantedOn, expiresOn }: { grantedOn: string; expiresOn: string }) {
  return acquisitionPermitInputSchema.safeParse({
    ledgerPurpose: "shooting",
    name: "12番",
    permitPurpose: "標的射撃",
    grantedOn,
    expiresOn,
    quantity: 5000,
  });
}

describe("acquisitionPermitInputSchema", () => {
  it("有効期間は付与日から1年後の前日まで登録できる", () => {
    expect(parsePermit({ grantedOn: "2026-09-29", expiresOn: "2027-09-28" }).success).toBe(true);
  });

  it("付与日から1年を超える有効期限は登録できない", () => {
    const result = parsePermit({ grantedOn: "2026-09-29", expiresOn: "2027-09-29" });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ["expiresOn"],
        message: "譲受許可の有効期間は1年以内です。有効期限は2027/09/28以前にしてください",
      }),
    ]);
  });

  it("年の打ち間違い（1年後の年を2年後にした）を拒否する", () => {
    expect(parsePermit({ grantedOn: "2026-09-29", expiresOn: "2028-09-28" }).success).toBe(false);
  });

  it("有効期限が付与日より前なら拒否する", () => {
    expect(parsePermit({ grantedOn: "2026-09-29", expiresOn: "2026-09-28" }).success).toBe(false);
  });
});

describe("acquisitionPermitInputSchema（付与日が日付でないとき）", () => {
  it.each([
    "",
    "2026-13-40",
    "abc",
  ])("付与日 %j は例外を投げずに日付の誤りとして拒否する", (grantedOn) => {
    const result = parsePermit({ grantedOn, expiresOn: "2025-02-28" });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toContainEqual(["grantedOn"]);
  });
});
