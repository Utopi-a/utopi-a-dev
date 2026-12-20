import { z } from "zod";
import { computePeriodEndIsoDate } from "@/lib/date/compute-period-end-iso-date";
import { formatIsoDateForDisplay } from "@/lib/date/format-iso-date-for-display";
import { acquisitionPermitNameOptions } from "./acquisition-permit-name-options";
import { acquisitionPermitPurposeOptions } from "./acquisition-permit-purpose-options";
import { ledgerPurposes } from "./ledger-purpose";

const isoDateSchema = z.string().date();

/**
 * 譲受許可の有効期限として登録できる最も遅い日（付与日から1年後の前日）。付与日が日付でなければ null。
 * 火薬類取締法17条6項により、許可証の有効期間は1年以内で定められるため。
 */
export function getLatestAcquisitionPermitExpiresOn({
  grantedOn,
}: {
  grantedOn: string;
}): string | null {
  if (!isoDateSchema.safeParse(grantedOn).success) return null;
  return computePeriodEndIsoDate({ startsOn: grantedOn, years: 1 });
}

export const acquisitionPermitInputSchema = z
  .object({
    ledgerPurpose: z.enum(ledgerPurposes),
    name: z.enum(acquisitionPermitNameOptions),
    permitPurpose: z.enum(acquisitionPermitPurposeOptions),
    grantedOn: isoDateSchema,
    expiresOn: isoDateSchema,
    quantity: z.number().int().min(1),
    memo: z.string().max(500).optional(),
  })
  .superRefine(({ grantedOn, expiresOn }, context) => {
    if (expiresOn < grantedOn) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "有効期限は付与日以降にしてください",
        path: ["expiresOn"],
      });
      return;
    }
    const latestExpiresOn = getLatestAcquisitionPermitExpiresOn({ grantedOn });
    if (latestExpiresOn !== null && expiresOn > latestExpiresOn) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `譲受許可の有効期間は1年以内です。有効期限は${formatIsoDateForDisplay({ value: latestExpiresOn })}以前にしてください`,
        path: ["expiresOn"],
      });
    }
  });

export type AcquisitionPermitInput = z.infer<typeof acquisitionPermitInputSchema>;
