"use server";

import { and, eq, isNull, min, ne } from "drizzle-orm";
import { db } from "@/db";
import {
  ammoAcquisitionPermit,
  ammoLedgerEntry,
  ammoPermitEvent,
  ammoType,
} from "@/db/schema/ammo-ledger";
import { resolveAmmoUserForMutation } from "@/features/ammo-ledger/auth/require-ammo-user";
import {
  type AmmoLedgerMutationTx,
  acquireLedgerAdvisoryLock,
} from "@/features/ammo-ledger/ledger/lock/acquire-ledger-advisory-lock/acquire-ledger-advisory-lock";
import { assertDatesNotLocked } from "@/features/ammo-ledger/ledger/lock/assert-dates-not-locked/assert-dates-not-locked";
import { buildYearOpeningDay } from "@/features/ammo-ledger/opening-balance/build-year-day/build-year-day";
import type { LedgerPurpose } from "@/features/ammo-ledger/schema/ledger-purpose";
import {
  type OpeningBalancePermitCarryoverInput,
  openingBalanceInputSchema,
} from "@/features/ammo-ledger/schema/opening-balance-schema";
import { checkStockBeforeSave } from "@/features/ammo-ledger/transactions/check-stock-before-save/check-stock-before-save";

type SaveOpeningBalanceTx = AmmoLedgerMutationTx;

async function deleteCarryoverPermit({
  tx,
  permitId,
}: {
  tx: SaveOpeningBalanceTx;
  permitId: string;
}) {
  await tx.delete(ammoAcquisitionPermit).where(eq(ammoAcquisitionPermit.id, permitId));
}

async function upsertCarryoverPermit({
  tx,
  userId,
  year,
  purpose,
  openingDay,
  carryover,
  existingPermitEvent,
}: {
  tx: SaveOpeningBalanceTx;
  userId: string;
  year: number;
  purpose: LedgerPurpose;
  openingDay: string;
  carryover: OpeningBalancePermitCarryoverInput;
  existingPermitEvent: typeof ammoPermitEvent.$inferSelect | null;
}) {
  const memo = `${year}年の許可残数繰越`;
  const now = new Date();

  if (existingPermitEvent?.permitId) {
    const permitId = existingPermitEvent.permitId;

    await tx
      .update(ammoAcquisitionPermit)
      .set({
        name: carryover.name,
        permitPurpose: carryover.permitPurpose,
        quantity: carryover.quantity,
        expiresOn: carryover.expiresOn,
        updatedAt: now,
      })
      .where(eq(ammoAcquisitionPermit.id, permitId));

    await tx
      .update(ammoPermitEvent)
      .set({
        quantity: carryover.quantity,
        updatedAt: now,
      })
      .where(eq(ammoPermitEvent.id, existingPermitEvent.id));

    const [existingExpiryEvent] = await tx
      .select()
      .from(ammoPermitEvent)
      .where(and(eq(ammoPermitEvent.permitId, permitId), eq(ammoPermitEvent.eventKind, "expiry")));

    if (existingExpiryEvent) {
      await tx
        .update(ammoPermitEvent)
        .set({
          occurredOn: carryover.expiresOn,
          updatedAt: now,
        })
        .where(eq(ammoPermitEvent.id, existingExpiryEvent.id));
      return;
    }

    await tx.insert(ammoPermitEvent).values({
      id: crypto.randomUUID(),
      userId,
      permitId,
      purpose,
      eventKind: "expiry",
      occurredOn: carryover.expiresOn,
      quantity: 0,
      memo: "許可有効期限",
    });
    return;
  }

  const permitId = crypto.randomUUID();

  await tx.insert(ammoAcquisitionPermit).values({
    id: permitId,
    userId,
    ledgerPurpose: purpose,
    name: carryover.name,
    permitPurpose: carryover.permitPurpose,
    grantedOn: openingDay,
    expiresOn: carryover.expiresOn,
    quantity: carryover.quantity,
    memo,
  });

  if (existingPermitEvent) {
    await tx
      .update(ammoPermitEvent)
      .set({
        permitId,
        quantity: carryover.quantity,
        updatedAt: now,
      })
      .where(eq(ammoPermitEvent.id, existingPermitEvent.id));
  } else {
    await tx.insert(ammoPermitEvent).values({
      id: crypto.randomUUID(),
      userId,
      permitId,
      purpose,
      eventKind: "carryover",
      occurredOn: openingDay,
      quantity: carryover.quantity,
      memo,
    });
  }

  await tx.insert(ammoPermitEvent).values({
    id: crypto.randomUUID(),
    userId,
    permitId,
    purpose,
    eventKind: "expiry",
    occurredOn: carryover.expiresOn,
    quantity: 0,
    memo: "許可有効期限",
  });
}

export async function saveOpeningBalanceAction(input: unknown) {
  const userResult = await resolveAmmoUserForMutation();
  if (!userResult.ok) {
    return userResult;
  }
  const user = userResult.user;
  const parsed = openingBalanceInputSchema.safeParse(input);

  if (!parsed.success) {
    // 有効期限の誤りは画面の入力だけでは気づきにくいため、理由をそのまま返す。
    const expiresOnIssue = parsed.error.issues.find((issue) => issue.path.at(-1) === "expiresOn");
    return { ok: false as const, error: expiresOnIssue?.message ?? "入力内容を確認してください" };
  }

  const { year, purpose, permitCarryovers, stockByAmmoType } = parsed.data;
  const openingDay = buildYearOpeningDay({ year });

  const submittedPermitIds = new Set(
    permitCarryovers.map((carryover) => carryover.permitId).filter(Boolean),
  );

  const transactionResult = await db.transaction(async (tx) => {
    await acquireLedgerAdvisoryLock({ tx, userId: user.id });

    const lockCheck = await assertDatesNotLocked({
      userId: user.id,
      dates: [openingDay],
      executor: tx,
    });
    if (!lockCheck.ok) {
      return { ok: false as const, error: lockCheck.error };
    }

    const [ammoTypes, existingPermitEvents, existingStockEntries, regularEntryOrder] =
      await Promise.all([
        tx.select().from(ammoType).where(eq(ammoType.userId, user.id)),
        tx
          .select()
          .from(ammoPermitEvent)
          .where(
            and(
              eq(ammoPermitEvent.userId, user.id),
              eq(ammoPermitEvent.purpose, purpose),
              eq(ammoPermitEvent.eventKind, "carryover"),
              eq(ammoPermitEvent.occurredOn, openingDay),
            ),
          ),
        tx
          .select()
          .from(ammoLedgerEntry)
          .where(
            and(
              eq(ammoLedgerEntry.userId, user.id),
              eq(ammoLedgerEntry.purpose, purpose),
              eq(ammoLedgerEntry.category, "carryover"),
              eq(ammoLedgerEntry.occurredOn, openingDay),
              isNull(ammoLedgerEntry.voidedAt),
            ),
          ),
        tx
          .select({ dayOrder: min(ammoLedgerEntry.dayOrder) })
          .from(ammoLedgerEntry)
          .where(
            and(
              eq(ammoLedgerEntry.userId, user.id),
              eq(ammoLedgerEntry.purpose, purpose),
              ne(ammoLedgerEntry.category, "carryover"),
              eq(ammoLedgerEntry.occurredOn, openingDay),
              isNull(ammoLedgerEntry.voidedAt),
            ),
          ),
      ]);

    const firstRegularDayOrder = regularEntryOrder[0]?.dayOrder;

    const ammoTypeById = new Map(ammoTypes.map((type) => [type.id, type]));
    for (const ammoTypeId of Object.keys(stockByAmmoType)) {
      if (!ammoTypeById.has(ammoTypeId)) {
        return { ok: false as const, error: "未登録の弾種が含まれています" };
      }
    }

    const existingCarryoverByPermitId = new Map(
      existingPermitEvents
        .filter((event) => event.permitId !== null)
        .map((event) => [event.permitId as string, event]),
    );
    const existingStockEntriesByAmmoTypeId = new Map<
      string,
      (typeof existingStockEntries)[number][]
    >();
    for (const entry of existingStockEntries) {
      if (!entry.ammoTypeId) {
        continue;
      }
      const entries = existingStockEntriesByAmmoTypeId.get(entry.ammoTypeId);
      if (entries) {
        entries.push(entry);
      } else {
        existingStockEntriesByAmmoTypeId.set(entry.ammoTypeId, [entry]);
      }
    }

    const openingEntryIdentityByAmmoTypeId = new Map(
      Object.keys(stockByAmmoType).map((ammoTypeId) => {
        const existingEntry = existingStockEntriesByAmmoTypeId.get(ammoTypeId)?.[0];
        return [
          ammoTypeId,
          {
            id: existingEntry?.id ?? crypto.randomUUID(),
            createdAt: existingEntry?.createdAt ?? new Date(),
            // 年初残数は元旦の入出庫より先に適用する。
            dayOrder: Math.min(existingEntry?.dayOrder ?? 0, (firstRegularDayOrder ?? 1) - 1),
          },
        ] as const;
      }),
    );

    const stockCheck = await checkStockBeforeSave({
      tx,
      userId: user.id,
      excludedLedgerEntryIds: existingStockEntries.map((entry) => entry.id),
      changes: Object.entries(stockByAmmoType).flatMap(([ammoTypeId, quantity]) => {
        const ammoTypeRow = ammoTypeById.get(ammoTypeId);
        if (!ammoTypeRow) {
          return [];
        }
        return [
          {
            id: openingEntryIdentityByAmmoTypeId.get(ammoTypeId)?.id ?? crypto.randomUUID(),
            ammoTypeId,
            ammoTypeName: ammoTypeRow.name,
            purpose,
            category: "carryover" as const,
            quantity,
            occurredOn: openingDay,
            dayOrder: openingEntryIdentityByAmmoTypeId.get(ammoTypeId)?.dayOrder ?? 0,
            createdAt: openingEntryIdentityByAmmoTypeId.get(ammoTypeId)?.createdAt ?? new Date(),
          },
        ];
      }),
    });
    if (!stockCheck.ok) {
      return stockCheck;
    }

    for (const existingEvent of existingPermitEvents) {
      if (!existingEvent.permitId) {
        await tx.delete(ammoPermitEvent).where(eq(ammoPermitEvent.id, existingEvent.id));
        continue;
      }

      if (!submittedPermitIds.has(existingEvent.permitId)) {
        await deleteCarryoverPermit({ tx, permitId: existingEvent.permitId });
      }
    }

    for (const carryover of permitCarryovers) {
      const existingPermitEvent = carryover.permitId
        ? (existingCarryoverByPermitId.get(carryover.permitId) ?? null)
        : null;

      await upsertCarryoverPermit({
        tx,
        userId: user.id,
        year,
        purpose,
        openingDay,
        carryover,
        existingPermitEvent,
      });
    }

    const ammoTypeIds = new Set([
      ...Object.keys(stockByAmmoType),
      ...existingStockEntriesByAmmoTypeId.keys(),
    ]);

    for (const ammoTypeId of ammoTypeIds) {
      const quantity = stockByAmmoType[ammoTypeId];
      const existingEntries = existingStockEntriesByAmmoTypeId.get(ammoTypeId) ?? [];
      const existingEntry = existingEntries[0];
      const ammoTypeRow = ammoTypeById.get(ammoTypeId);

      if (!ammoTypeRow) {
        continue;
      }

      for (const duplicateEntry of existingEntries.slice(1)) {
        await tx
          .update(ammoLedgerEntry)
          .set({ voidedAt: new Date(), updatedAt: new Date() })
          .where(eq(ammoLedgerEntry.id, duplicateEntry.id));
      }

      if (quantity !== undefined) {
        const identity = openingEntryIdentityByAmmoTypeId.get(ammoTypeId);
        if (existingEntry) {
          await tx
            .update(ammoLedgerEntry)
            .set({
              quantity,
              dayOrder: identity?.dayOrder ?? 0,
              ammoTypeName: ammoTypeRow.name,
              ammoCartridgeType: ammoTypeRow.cartridgeType,
              ammoCaliber: ammoTypeRow.caliber,
              ammoGaugeNumber: ammoTypeRow.gaugeNumber,
              updatedAt: new Date(),
            })
            .where(eq(ammoLedgerEntry.id, existingEntry.id));
        } else {
          await tx.insert(ammoLedgerEntry).values({
            id: identity?.id ?? crypto.randomUUID(),
            userId: user.id,
            transactionId: null,
            category: "carryover",
            purpose,
            occurredOn: openingDay,
            dayOrder: identity?.dayOrder ?? 0,
            ammoTypeId: ammoTypeRow.id,
            ammoTypeName: ammoTypeRow.name,
            ammoCartridgeType: ammoTypeRow.cartridgeType,
            ammoCaliber: ammoTypeRow.caliber,
            ammoGaugeNumber: ammoTypeRow.gaugeNumber,
            quantity,
            location: null,
            counterpartyName: null,
            counterpartyAddress: null,
            gunId: null,
            gunName: null,
            gunNumber: null,
            gunPermitNumber: null,
            createdAt: identity?.createdAt ?? new Date(),
          });
        }
        continue;
      }

      if (existingEntry) {
        await tx
          .update(ammoLedgerEntry)
          .set({ voidedAt: new Date(), updatedAt: new Date() })
          .where(eq(ammoLedgerEntry.id, existingEntry.id));
      }
    }

    return { ok: true as const };
  });

  if (!transactionResult.ok) {
    return transactionResult;
  }

  return { ok: true as const };
}
