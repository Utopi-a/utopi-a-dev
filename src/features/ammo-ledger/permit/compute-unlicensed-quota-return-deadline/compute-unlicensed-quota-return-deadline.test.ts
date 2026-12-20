import { describe, expect, it } from "vitest";
import { computeUnlicensedQuotaReturnDeadline } from "./compute-unlicensed-quota-return-deadline";

describe("computeUnlicensedQuotaReturnDeadline", () => {
  it("期間の末日から30日後を返納期限にする", () => {
    expect(computeUnlicensedQuotaReturnDeadline({ expiresOn: "2027-02-15" })).toBe("2027-03-17");
  });

  it("年をまたいでも暦どおりに数える", () => {
    expect(computeUnlicensedQuotaReturnDeadline({ expiresOn: "2026-12-15" })).toBe("2027-01-14");
  });
});
