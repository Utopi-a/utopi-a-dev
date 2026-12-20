"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { ammoAcquisitionPermit } from "@/db/schema/ammo-ledger";
import { resolveAmmoUserForMutation } from "@/features/ammo-ledger/auth/require-ammo-user";
import { listLedgerEntries } from "@/features/ammo-ledger/ledger/list-ledger-entries/list-ledger-entries";
import { listPermitEvents } from "@/features/ammo-ledger/permit/list-permit-events/list-permit-events";
import { resolvePermitStatuses } from "@/features/ammo-ledger/permit/resolve-permit-status/resolve-permit-status";
import type { LedgerPurpose } from "@/features/ammo-ledger/schema/ledger-purpose";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

const permitReturnInputSchema = z.object({
  id: z.string().min(1),
  returnedOn: z.string().date().nullable(),
});

/** 譲受許可・無許可譲受票の返納日を記録する。returnedOn が null なら返納の記録を取り消す。 */
export async function updateAcquisitionPermitReturnAction(input: {
  id: string;
  returnedOn: string | null;
}) {
  const userResult = await resolveAmmoUserForMutation();
  if (!userResult.ok) {
    return userResult;
  }
  const user = userResult.user;
  const parsed = permitReturnInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: "入力内容を確認してください" };
  }
  const { id, returnedOn } = parsed.data;

  const [permit] = await db
    .select()
    .from(ammoAcquisitionPermit)
    .where(and(eq(ammoAcquisitionPermit.id, id), eq(ammoAcquisitionPermit.userId, user.id)));
  if (!permit) {
    return { ok: false as const, error: "許可が見つかりません" };
  }
  if (returnedOn !== null) {
    const today = getTokyoIsoDate();
    if (returnedOn < permit.grantedOn || returnedOn > today) {
      return { ok: false as const, error: "返納日は付与日から今日までの日付にしてください" };
    }
    // 有効中の許可の早期返納は残数の計算を変えるため扱わない。使い切った許可は利用者が必ず返納するため、
    // 返し忘れが起きうる期限切れの許可だけを記録の対象にする。
    // 記録済みの返納は帳簿の訂正で状態が変わっても画面から直せるため、状態は新しく記録するときだけ確かめる
    if (permit.returnedOn === null) {
      const purpose = permit.ledgerPurpose as LedgerPurpose;
      const [permitEvents, ledgerEntries] = await Promise.all([
        listPermitEvents({ userId: user.id, purpose }),
        listLedgerEntries({ userId: user.id, purpose }),
      ]);
      const [{ status }] = resolvePermitStatuses({
        permits: [permit],
        permitEvents,
        ledgerEntries,
        today,
      });
      if (status !== "expired") {
        return {
          ok: false as const,
          error: "返納を記録できるのは、残りを残して期限が切れた許可だけです",
        };
      }
    }
  }

  await db
    .update(ammoAcquisitionPermit)
    .set({ returnedOn, updatedAt: new Date() })
    .where(and(eq(ammoAcquisitionPermit.id, id), eq(ammoAcquisitionPermit.userId, user.id)));

  return { ok: true as const };
}
