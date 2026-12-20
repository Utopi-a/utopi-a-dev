import { readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LedgerCategory } from "@/features/ammo-ledger/schema/ledger-category";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

const databaseName = `ammo_server_integration_${crypto.randomUUID().replaceAll("-", "")}`;
let admin: ReturnType<typeof postgres> | undefined;
let sql: ReturnType<typeof postgres>;
let createBulkTransactionsAction: typeof import("@/features/ammo-ledger/transactions/create-bulk-transactions/create-bulk-transactions-action").createBulkTransactionsAction;
let saveOpeningBalanceAction: typeof import("@/features/ammo-ledger/opening-balance/save-opening-balance/save-opening-balance-action").saveOpeningBalanceAction;
let upsertLedgerProfileAction: typeof import("@/features/ammo-ledger/profile/upsert-ledger-profile/upsert-ledger-profile-action").upsertLedgerProfileAction;
let getLedgerProfile: typeof import("@/features/ammo-ledger/profile/get-ledger-profile/get-ledger-profile").getLedgerProfile;
let createTransactionAction: typeof import("@/features/ammo-ledger/transactions/create-transaction/create-transaction-action").createTransactionAction;
let createUnlicensedAcquisitionQuotaAction: typeof import("@/features/ammo-ledger/permit/create-unlicensed-acquisition-quota/create-unlicensed-acquisition-quota-action").createUnlicensedAcquisitionQuotaAction;
let updateAcquisitionPermitReturnAction: typeof import("@/features/ammo-ledger/permit/update-acquisition-permit-return/update-acquisition-permit-return-action").updateAcquisitionPermitReturnAction;
let reorderLedgerEntryAction: typeof import("@/features/ammo-ledger/transactions/reorder-ledger-entry/reorder-ledger-entry-action").reorderLedgerEntryAction;
let getDb: typeof import("@/db").getDb | undefined;
let databaseCreated = false;

beforeAll(async () => {
  const databaseUrl = process.env.E2E_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("E2E_DATABASE_URL must point to the dedicated local PostgreSQL instance");
  }
  const target = new URL(databaseUrl);
  if (
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    target.hostname !== "127.0.0.1" ||
    target.port !== "55440" ||
    target.pathname !== "/ammo_perf" ||
    target.search !== ""
  ) {
    throw new Error("Integration tests only allow 127.0.0.1:55440/ammo_perf without URL options");
  }

  admin = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  await admin`create database ${admin(databaseName)}`;
  databaseCreated = true;
  target.pathname = `/${databaseName}`;
  sql = postgres(target.toString(), { max: 1, onnotice: () => {} });

  const migrationDirectory = path.resolve(import.meta.dirname, "../../drizzle");
  const journal = JSON.parse(
    await readFile(path.join(migrationDirectory, "meta/_journal.json"), "utf8"),
  ) as { entries: { tag: string }[] };
  for (const migration of journal.entries) {
    const source = await readFile(path.join(migrationDirectory, `${migration.tag}.sql`), "utf8");
    for (const statement of source.split("--> statement-breakpoint")) {
      if (statement.trim()) await sql.unsafe(statement);
    }
  }

  vi.stubEnv("DATABASE_URL", target.toString());
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("BETTER_AUTH_SECRET", "local-integration-auth-secret-00000000000000000000");
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3140");
  ({ getDb } = await import("@/db"));
  ({ createBulkTransactionsAction } = await import(
    "@/features/ammo-ledger/transactions/create-bulk-transactions/create-bulk-transactions-action"
  ));
  ({ createTransactionAction } = await import(
    "@/features/ammo-ledger/transactions/create-transaction/create-transaction-action"
  ));
  ({ createUnlicensedAcquisitionQuotaAction } = await import(
    "@/features/ammo-ledger/permit/create-unlicensed-acquisition-quota/create-unlicensed-acquisition-quota-action"
  ));
  ({ updateAcquisitionPermitReturnAction } = await import(
    "@/features/ammo-ledger/permit/update-acquisition-permit-return/update-acquisition-permit-return-action"
  ));
  ({ reorderLedgerEntryAction } = await import(
    "@/features/ammo-ledger/transactions/reorder-ledger-entry/reorder-ledger-entry-action"
  ));
  ({ saveOpeningBalanceAction } = await import(
    "@/features/ammo-ledger/opening-balance/save-opening-balance/save-opening-balance-action"
  ));
  ({ upsertLedgerProfileAction } = await import(
    "@/features/ammo-ledger/profile/upsert-ledger-profile/upsert-ledger-profile-action"
  ));
  ({ getLedgerProfile } = await import(
    "@/features/ammo-ledger/profile/get-ledger-profile/get-ledger-profile"
  ));
});

afterAll(async () => {
  try {
    if (getDb) await getDb().$client.end({ timeout: 5 });
    if (sql) await sql.end({ timeout: 5 });
    if (admin && databaseCreated) await admin`drop database ${admin(databaseName)}`;
  } finally {
    if (admin) await admin.end({ timeout: 5 });
    vi.unstubAllEnvs();
  }
});

async function seedLedger({ stock }: { stock: number }) {
  const id = crypto.randomUUID();
  const fixture = {
    userId: `user-${id}`,
    email: `${id}@ammo-integration.invalid`,
    ammoTypeId: `ammo-${id}`,
    gunId: `gun-${id}`,
    rangeId: `range-${id}`,
    counterpartyId: `counterparty-${id}`,
  };
  await sql`insert into "user" (id, name, email, email_verified)
    values (${fixture.userId}, 'Integration User', ${fixture.email}, true)`;
  await sql`insert into ammo_type
    (id, user_id, name, caliber, cartridge_type, rounds_per_box, classification_confirmed_at)
    values (${fixture.ammoTypeId}, ${fixture.userId}, '12番・散弾', '12', 'shotgun_shot', 25, now())`;
  await sql`insert into ammo_gun
    (id, user_id, name, gun_number, permit_number, gun_type, caliber)
    values (${fixture.gunId}, ${fixture.userId}, '上下二連', '12345', '67890', 'shotgun', '12')`;
  await sql`insert into ammo_range (id, user_id, name, address)
    values (${fixture.rangeId}, ${fixture.userId}, '射撃場', '東京都')`;
  await sql`insert into ammo_counterparty (id, user_id, name, address)
    values (${fixture.counterpartyId}, ${fixture.userId}, '銃砲店', '東京都')`;
  await sql`insert into ammo_acquisition_permit
    (id, user_id, ledger_purpose, name, permit_purpose, granted_on, expires_on, quantity)
    values (${`permit-${id}`}, ${fixture.userId}, 'shooting', 'test', 'shooting',
      '2026-01-01', '2026-12-31', 10000)`;
  await sql`insert into ammo_ledger_entry
    (id, user_id, category, purpose, occurred_on, day_order, ammo_type_id, ammo_type_name, quantity)
    values (${`opening-${id}`}, ${fixture.userId}, 'carryover', 'shooting', '2026-01-01', 0,
      ${fixture.ammoTypeId}, '12番・散弾', ${stock})`;
  vi.stubEnv("AMMO_LEDGER_DEV_USER_EMAIL", fixture.email);
  return fixture;
}

function consumeInput({
  fixture,
  quantity = 1,
}: {
  fixture: Awaited<ReturnType<typeof seedLedger>>;
  quantity?: number;
}) {
  return {
    inputKind: "consume" as const,
    purpose: "shooting" as const,
    occurredOn: "2026-09-10",
    ammoTypeId: fixture.ammoTypeId,
    gunId: fixture.gunId,
    rangeId: fixture.rangeId,
    outerBoxCount: 0,
    boxCount: 0,
    looseRounds: quantity,
  };
}

async function savedCounts({ userId }: { userId: string }) {
  const [result] = await sql`
    select
      (select count(*)::int from ammo_transaction where user_id = ${userId}) as transactions,
      (select count(*)::int from ammo_ledger_entry
        where user_id = ${userId} and transaction_id is not null) as entries`;
  return result;
}

describe("ammo ledger server mutations against local PostgreSQL", () => {
  it("プロフィールのふりがなと所持許可証番号を保存し、前後の空白だけ除いて先頭の0を保持する", async () => {
    const fixture = await seedLedger({ stock: 0 });
    await expect(
      upsertLedgerProfileAction({
        ownerName: "山田 太郎",
        ownerFurigana: "  やまだ たろう  ",
        possessionPermitCertificateNumber: "  00123456789  ",
      }),
    ).resolves.toEqual({ ok: true });

    expect(await getLedgerProfile({ userId: fixture.userId })).toMatchObject({
      userId: fixture.userId,
      ownerName: "山田 太郎",
      ownerFurigana: "やまだ たろう",
      possessionPermitCertificateNumber: "00123456789",
    });
    expect(
      await sql`select owner_furigana, possession_permit_certificate_number
        from ammo_ledger_profile where user_id = ${fixture.userId}`,
    ).toEqual([
      { owner_furigana: "やまだ たろう", possession_permit_certificate_number: "00123456789" },
    ]);
  });

  it("保存済みのふりがなと所持許可証番号を更新し、空欄または未指定で削除できる", async () => {
    const fixture = await seedLedger({ stock: 0 });
    const original = {
      ownerName: "山田 太郎",
      ownerFurigana: "やまだ たろう",
      possessionPermitCertificateNumber: "00123456789",
    };
    await expect(upsertLedgerProfileAction(original)).resolves.toEqual({ ok: true });
    await expect(
      upsertLedgerProfileAction({
        ...original,
        ownerFurigana: "やまだ じろう",
        possessionPermitCertificateNumber: "00987654321",
      }),
    ).resolves.toEqual({ ok: true });
    expect(await getLedgerProfile({ userId: fixture.userId })).toMatchObject({
      ownerFurigana: "やまだ じろう",
      possessionPermitCertificateNumber: "00987654321",
    });

    for (const cleared of [
      { ownerName: original.ownerName, ownerFurigana: "  ", possessionPermitCertificateNumber: "" },
      { ownerName: original.ownerName },
    ]) {
      await expect(upsertLedgerProfileAction(original)).resolves.toEqual({ ok: true });
      await expect(upsertLedgerProfileAction(cleared)).resolves.toEqual({ ok: true });
      expect(await getLedgerProfile({ userId: fixture.userId })).toMatchObject({
        ownerName: original.ownerName,
        ownerFurigana: null,
        possessionPermitCertificateNumber: null,
      });
    }
    expect(
      await sql`select count(*)::int as count from ammo_ledger_profile
        where user_id = ${fixture.userId}`,
    ).toEqual([{ count: 1 }]);
  });

  it("プロフィール保存に他ユーザーのIDを混ぜても認証済み利用者だけを更新する", async () => {
    const other = await seedLedger({ stock: 0 });
    await expect(
      upsertLedgerProfileAction({
        ownerName: "別の利用者",
        ownerFurigana: "べつのりようしゃ",
        possessionPermitCertificateNumber: "00888888888",
      }),
    ).resolves.toEqual({ ok: true });
    const otherBefore = await getLedgerProfile({ userId: other.userId });

    const fixture = await seedLedger({ stock: 0 });
    await expect(
      upsertLedgerProfileAction({
        userId: other.userId,
        ownerName: "山田 太郎",
        ownerFurigana: "やまだ たろう",
        possessionPermitCertificateNumber: "00123456789",
      }),
    ).resolves.toEqual({ ok: true });
    expect(await getLedgerProfile({ userId: fixture.userId })).toMatchObject({
      userId: fixture.userId,
      ownerName: "山田 太郎",
      ownerFurigana: "やまだ たろう",
      possessionPermitCertificateNumber: "00123456789",
    });
    expect(await getLedgerProfile({ userId: other.userId })).toEqual(otherBefore);
  });

  it("ふりがなと所持許可証番号の不正入力では新規作成も既存プロフィールの変更も行わない", async () => {
    const fixture = await seedLedger({ stock: 0 });
    const valid = {
      ownerName: "山田 太郎",
      ownerFurigana: "やまだ たろう",
      possessionPermitCertificateNumber: "00123456789",
    };
    await expect(
      upsertLedgerProfileAction({ ...valid, ownerFurigana: "あ".repeat(101) }),
    ).resolves.toEqual({ ok: false, error: "入力内容を確認してください" });
    expect(await getLedgerProfile({ userId: fixture.userId })).toBeNull();

    await expect(upsertLedgerProfileAction(valid)).resolves.toEqual({ ok: true });
    const before = await getLedgerProfile({ userId: fixture.userId });
    for (const invalid of [
      { ownerFurigana: "あ".repeat(101) },
      { possessionPermitCertificateNumber: "0".repeat(101) },
      { ownerFurigana: 123 },
      { possessionPermitCertificateNumber: 123 },
    ]) {
      await expect(upsertLedgerProfileAction({ ...valid, ...invalid })).resolves.toEqual({
        ok: false,
        error: "入力内容を確認してください",
      });
      expect(await getLedgerProfile({ userId: fixture.userId })).toEqual(before);
    }
  });

  it("追加項目のない従来のプロフィールを読み込み、既存項目を保持して保存できる", async () => {
    const fixture = await seedLedger({ stock: 0 });
    await sql`insert into ammo_ledger_profile
      (user_id, owner_name, owner_address, owner_birth_date, owner_phone)
      values (${fixture.userId}, '山田 太郎', '東京都新宿区', '1990-01-02', '03-1234-5678')`;
    const expected = {
      userId: fixture.userId,
      ownerName: "山田 太郎",
      ownerAddress: "東京都新宿区",
      ownerBirthDate: "1990-01-02",
      ownerPhone: "03-1234-5678",
      ownerFurigana: null,
      possessionPermitCertificateNumber: null,
    };
    expect(await getLedgerProfile({ userId: fixture.userId })).toMatchObject(expected);
    await expect(
      upsertLedgerProfileAction({
        ownerName: expected.ownerName,
        ownerAddress: expected.ownerAddress,
        ownerBirthDate: expected.ownerBirthDate,
        ownerPhone: expected.ownerPhone,
      }),
    ).resolves.toEqual({ ok: true });
    expect(await getLedgerProfile({ userId: fixture.userId })).toMatchObject(expected);
  });

  it("用途別残数がworkspace・編集用集計・棚卸下書きで一致し、取消行を含めない", async () => {
    const fixture = await seedLedger({ stock: 100 });
    await sql`insert into ammo_ledger_entry
      (id, user_id, category, purpose, occurred_on, ammo_type_id, ammo_type_name, quantity, voided_at)
      values
        (${crypto.randomUUID()}, ${fixture.userId}, 'carryover', 'hunting', '2026-01-01',
          ${fixture.ammoTypeId}, '12番・散弾', 50, null),
        (${crypto.randomUUID()}, ${fixture.userId}, 'acquire', 'shooting', '2026-06-01',
          ${fixture.ammoTypeId}, '12番・散弾', 999, now())`;
    await expect(
      createBulkTransactionsAction({ entries: [consumeInput({ fixture, quantity: 10 })] }),
    ).resolves.toMatchObject({ ok: true, createdCount: 1 });
    const { loadAmmoLedgerWorkspace } = await import(
      "@/features/ammo-ledger/workspace/load-ammo-ledger-workspace/load-ammo-ledger-workspace"
    );
    const { getInventorySummary } = await import(
      "@/features/ammo-ledger/ledger/get-inventory-summary/get-inventory-summary"
    );
    const { evaluateHomeStorageLimit } = await import(
      "@/features/ammo-ledger/ledger/compute-running-home-stock/compute-running-home-stock"
    );
    const { createDraftFromDiffAction } = await import(
      "@/features/ammo-ledger/transactions/create-draft/create-draft-action"
    );
    const workspace = await loadAmmoLedgerWorkspace({ userId: fixture.userId });
    expect(workspace.inventoryItems.map((item) => item.bookStock)).toEqual([140]);
    expect(
      (await getInventorySummary({ userId: fixture.userId })).map((item) => item.bookStock),
    ).toEqual([140]);
    expect(
      evaluateHomeStorageLimit({
        entries: workspace.entries.map((entry) => ({
          ...entry,
          category: entry.category as LedgerCategory,
        })),
      }).currentStock,
    ).toBe(140);
    const draft = await createDraftFromDiffAction({
      ammoTypeId: fixture.ammoTypeId,
      actualRounds: 135,
      inputKind: "consume",
      quantity: 5,
    });
    expect(draft).toMatchObject({ ok: true });
    expect(
      await sql`select status, computed_rounds, memo from ammo_transaction
      where user_id = ${fixture.userId} and status = 'draft'`,
    ).toEqual([{ status: "draft", computed_rounds: 5, memo: "棚卸し差分 -5発 からの下書き" }]);
  });

  it("消費編集の元行除外は年度繰越を再評価し、他弾種や保存済み履歴を変更しない", async () => {
    const fixture = await seedLedger({ stock: 400 });
    const olderConsumptionId = crypto.randomUUID();
    const otherAmmoTypeId = crypto.randomUUID();
    await sql`insert into ammo_type (id, user_id, name, caliber, cartridge_type, rounds_per_box)
      values (${otherAmmoTypeId}, ${fixture.userId}, '別弾種', '20', 'shotgun_shot', 25)`;
    await sql`insert into ammo_ledger_entry
      (id, user_id, category, purpose, occurred_on, ammo_type_id, ammo_type_name, quantity)
      values
        (${crypto.randomUUID()}, ${fixture.userId}, 'carryover', 'shooting', '2025-01-01',
          ${fixture.ammoTypeId}, '12番・散弾', 500),
        (${olderConsumptionId}, ${fixture.userId}, 'consume', 'shooting', '2025-06-01',
          ${fixture.ammoTypeId}, '12番・散弾', 100),
        (${crypto.randomUUID()}, ${fixture.userId}, 'carryover', 'shooting', '2025-01-01',
          ${otherAmmoTypeId}, '別弾種', 30)`;
    await expect(
      createBulkTransactionsAction({ entries: [consumeInput({ fixture, quantity: 50 })] }),
    ).resolves.toMatchObject({ ok: true });
    const [latestConsumption] = await sql`select id from ammo_ledger_entry
      where user_id = ${fixture.userId} and transaction_id is not null`;
    const before =
      await sql`select * from ammo_ledger_entry where user_id = ${fixture.userId} order by id`;
    const { getInventorySummary } = await import(
      "@/features/ammo-ledger/ledger/get-inventory-summary/get-inventory-summary"
    );
    for (const [excludedLedgerEntryId, expected] of [
      [undefined, 350],
      [olderConsumptionId, 350],
      [latestConsumption.id as string, 400],
    ] as const) {
      const items = await getInventorySummary({ userId: fixture.userId, excludedLedgerEntryId });
      expect(Object.fromEntries(items.map((item) => [item.ammoType.id, item.bookStock]))).toEqual({
        [fixture.ammoTypeId]: expected,
        [otherAmmoTypeId]: 30,
      });
    }
    expect(
      await sql`select * from ammo_ledger_entry where user_id = ${fixture.userId} order by id`,
    ).toEqual(before);
  });

  it("年初繰越の明示0を新規保存し、選択した用途・弾種だけの前年残数をリセットする", async () => {
    const fixture = await seedLedger({ stock: 10 });
    const otherAmmoTypeId = `other-${fixture.ammoTypeId}`;
    await sql`insert into ammo_type (id, user_id, name, caliber, cartridge_type, rounds_per_box)
      values (${otherAmmoTypeId}, ${fixture.userId}, '別弾種', '12', 'shotgun_shot', 25)`;
    await sql`insert into ammo_ledger_entry
      (id, user_id, category, purpose, occurred_on, ammo_type_id, ammo_type_name, quantity)
      values
        (${crypto.randomUUID()}, ${fixture.userId}, 'carryover', 'hunting', '2026-01-01',
          ${fixture.ammoTypeId}, '12番・散弾', 20),
        (${crypto.randomUUID()}, ${fixture.userId}, 'carryover', 'shooting', '2026-01-01',
          ${otherAmmoTypeId}, '別弾種', 30)`;

    await expect(
      saveOpeningBalanceAction({
        year: 2027,
        purpose: "shooting",
        permitCarryovers: [],
        stockByAmmoType: { [fixture.ammoTypeId]: 0 },
      }),
    ).resolves.toEqual({ ok: true });

    const { listLedgerEntries } = await import(
      "@/features/ammo-ledger/ledger/list-ledger-entries/list-ledger-entries"
    );
    const { getOpeningBalance } = await import(
      "@/features/ammo-ledger/opening-balance/get-opening-balance/get-opening-balance"
    );
    const { computeStockByAmmoType } = await import(
      "@/features/ammo-ledger/ledger/compute-stock/compute-stock"
    );
    const entries = await listLedgerEntries({ userId: fixture.userId });
    expect(
      getOpeningBalance({
        year: 2027,
        purpose: "shooting",
        entries,
        permitEvents: [],
        permits: [],
      }),
    ).toEqual({ permitCarryovers: [], stockByAmmoType: { [fixture.ammoTypeId]: 0 } });
    const stockEntries = entries.map((entry) => ({
      ...entry,
      category: entry.category as LedgerCategory,
    }));
    const shootingStock = computeStockByAmmoType({
      entries: stockEntries.filter((entry) => entry.purpose === "shooting"),
    });
    expect(shootingStock.get(fixture.ammoTypeId)).toBe(0);
    expect(shootingStock.get(otherAmmoTypeId)).toBe(30);
    const huntingStock = computeStockByAmmoType({
      entries: stockEntries.filter((entry) => entry.purpose === "hunting"),
    });
    expect(huntingStock.get(fixture.ammoTypeId)).toBe(20);
  });

  it("年初繰越を0へ更新して同じ記録を維持し、空欄相当の省略で取り消す", async () => {
    const fixture = await seedLedger({ stock: 10 });
    const [original] =
      await sql`select id from ammo_ledger_entry where user_id = ${fixture.userId}`;
    const input = { year: 2026, purpose: "shooting", permitCarryovers: [] };
    await expect(
      saveOpeningBalanceAction({ ...input, stockByAmmoType: { [fixture.ammoTypeId]: 0 } }),
    ).resolves.toEqual({ ok: true });
    expect(
      await sql`select id, category, quantity, voided_at from ammo_ledger_entry
        where user_id = ${fixture.userId}`,
    ).toEqual([{ id: original.id, category: "carryover", quantity: 0, voided_at: null }]);

    await expect(saveOpeningBalanceAction({ ...input, stockByAmmoType: {} })).resolves.toEqual({
      ok: true,
    });
    const [cancelled] = await sql`select id, quantity, voided_at is not null as voided
      from ammo_ledger_entry where user_id = ${fixture.userId}`;
    expect(cancelled).toEqual({ id: original.id, quantity: 0, voided: true });
    const { listLedgerEntries } = await import(
      "@/features/ammo-ledger/ledger/list-ledger-entries/list-ledger-entries"
    );
    expect(await listLedgerEntries({ userId: fixture.userId })).toEqual([]);
  });

  it("年初繰越の空欄は新しい0記録を作らず、前年の記録を維持する", async () => {
    const fixture = await seedLedger({ stock: 10 });
    const before = await sql`select * from ammo_ledger_entry where user_id = ${fixture.userId}`;
    await expect(
      saveOpeningBalanceAction({
        year: 2027,
        purpose: "shooting",
        permitCarryovers: [],
        stockByAmmoType: {},
      }),
    ).resolves.toEqual({ ok: true });
    expect(await sql`select * from ammo_ledger_entry where user_id = ${fixture.userId}`).toEqual(
      before,
    );
  });

  it.each([
    false,
    true,
  ])("年初繰越の0で後続消費が負在庫になる場合は残弾・許可繰越とも変更しない（既存: %s）", async (existing) => {
    const fixture = await seedLedger({ stock: 10 });
    if (existing) {
      await sql`insert into ammo_ledger_entry
        (id, user_id, category, purpose, occurred_on, ammo_type_id, ammo_type_name, quantity)
        values (${crypto.randomUUID()}, ${fixture.userId}, 'carryover', 'shooting', '2027-01-01',
          ${fixture.ammoTypeId}, '12番・散弾', 10)`;
    }
    // 未来の日付は記録できないため、翌年の消費を記録する日まで時計を進める。
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-02T03:00:00Z"));
    try {
      await expect(
        createBulkTransactionsAction({
          entries: [{ ...consumeInput({ fixture, quantity: 6 }), occurredOn: "2027-01-02" }],
        }),
      ).resolves.toMatchObject({ ok: true });
    } finally {
      vi.useRealTimers();
    }
    const beforeEntries = await sql`select * from ammo_ledger_entry
      where user_id = ${fixture.userId} order by id`;
    const beforePermits = await sql`select * from ammo_acquisition_permit
      where user_id = ${fixture.userId} order by id`;
    await expect(
      saveOpeningBalanceAction({
        year: 2027,
        purpose: "shooting",
        permitCarryovers: [
          { name: "12番", permitPurpose: "標的射撃", quantity: 100, expiresOn: "2027-12-31" },
        ],
        stockByAmmoType: { [fixture.ammoTypeId]: 0 },
      }),
    ).resolves.toEqual({
      ok: false,
      error: "12番・散弾の在庫が不足しています（射撃用、2027/01/02時点で残り0発、出庫6発）",
      shortage: { purpose: "shooting", occurredOn: "2027-01-02" },
    });
    expect(
      await sql`select * from ammo_ledger_entry where user_id = ${fixture.userId} order by id`,
    ).toEqual(beforeEntries);
    expect(
      await sql`select * from ammo_acquisition_permit where user_id = ${fixture.userId} order by id`,
    ).toEqual(beforePermits);
    expect(await sql`select * from ammo_permit_event where user_id = ${fixture.userId}`).toEqual(
      [],
    );
  });

  it.each([
    { existing: false, normalDayOrder: 0 },
    { existing: true, normalDayOrder: -2 },
  ])("年初繰越は元旦の通常入庫より前に保存する（既存: $existing）", async ({
    existing,
    normalDayOrder,
  }) => {
    const fixture = await seedLedger({ stock: 10 });
    if (existing) {
      await sql`update ammo_ledger_entry set occurred_on = '2027-01-01', day_order = 0
          where user_id = ${fixture.userId}`;
    }
    await sql`insert into ammo_ledger_entry
        (id, user_id, category, purpose, occurred_on, day_order, ammo_type_id, ammo_type_name,
          quantity, created_at)
        values (${crypto.randomUUID()}, ${fixture.userId}, 'receive', 'shooting', '2027-01-01',
          ${normalDayOrder}, ${fixture.ammoTypeId}, '12番・散弾', 10, '2025-01-01T00:00:00Z')`;
    await expect(
      saveOpeningBalanceAction({
        year: 2027,
        purpose: "shooting",
        permitCarryovers: [],
        stockByAmmoType: { [fixture.ammoTypeId]: 3 },
      }),
    ).resolves.toEqual({ ok: true });
    const { listLedgerEntries } = await import(
      "@/features/ammo-ledger/ledger/list-ledger-entries/list-ledger-entries"
    );
    const { computeStockByAmmoType } = await import(
      "@/features/ammo-ledger/ledger/compute-stock/compute-stock"
    );
    const entries = await listLedgerEntries({
      userId: fixture.userId,
      purpose: "shooting",
      from: "2027-01-01",
    });
    expect(entries.map(({ category }) => category)).toEqual(["carryover", "receive"]);
    expect(entries[0].dayOrder).toBeLessThan(normalDayOrder);
    expect(
      computeStockByAmmoType({
        entries: entries.map((entry) => ({ ...entry, category: entry.category as LedgerCategory })),
      }).get(fixture.ammoTypeId),
    ).toBe(13);
  });

  it("最近利用の射撃場と相手方は利用日順の8件に制限し、他ユーザーの記録を含めない", async () => {
    const fixture = await seedLedger({ stock: 10 });
    const otherUser = await seedLedger({ stock: 10 });
    const masters = Array.from({ length: 10 }, (_, index) => ({
      rangeId: `recent-range-${fixture.userId}-${index}`,
      counterpartyId: `recent-counterparty-${fixture.userId}-${index}`,
      name: `最近利用${index}`,
      address: `住所${index}`,
      catalogId: `catalog-${fixture.userId}-${index}`,
    }));
    for (const [index, master] of masters.entries()) {
      await sql`insert into ammo_range (id, user_id, name, address, catalog_id)
        values (${master.rangeId}, ${fixture.userId}, ${master.name}, ${master.address}, ${master.catalogId})`;
      await sql`insert into ammo_counterparty (id, user_id, name, address, catalog_id)
        values (${master.counterpartyId}, ${fixture.userId}, ${master.name}, ${master.address}, ${master.catalogId})`;
      const occurredOn = `2026-09-${String(index + 1).padStart(2, "0")}`;
      await sql`insert into ammo_transaction
        (id, user_id, status, input_kind, purpose, occurred_on, range_id)
        values (${crypto.randomUUID()}, ${fixture.userId}, 'confirmed', 'consume', 'shooting',
          ${occurredOn}, ${master.rangeId})`;
      await sql`insert into ammo_transaction
        (id, user_id, status, input_kind, purpose, occurred_on, counterparty_id)
        values (${crypto.randomUUID()}, ${fixture.userId}, 'confirmed', 'acquire', 'shooting',
          ${occurredOn}, ${master.counterpartyId})`;
    }
    await sql`insert into ammo_transaction
      (id, user_id, status, input_kind, purpose, occurred_on, range_id, counterparty_id)
      values
        (${crypto.randomUUID()}, ${fixture.userId}, 'confirmed', 'consume', 'shooting', '2026-09-30',
          ${masters[0].rangeId}, ${masters[0].counterpartyId}),
        (${crypto.randomUUID()}, ${otherUser.userId}, 'confirmed', 'consume', 'shooting', '2026-12-31',
          ${otherUser.rangeId}, ${otherUser.counterpartyId}),
        (${crypto.randomUUID()}, ${fixture.userId}, 'confirmed', 'consume', 'shooting', '2026-12-30',
          ${otherUser.rangeId}, ${otherUser.counterpartyId}),
        (${crypto.randomUUID()}, ${otherUser.userId}, 'confirmed', 'consume', 'shooting', '2026-12-29',
          ${masters[1].rangeId}, ${masters[1].counterpartyId})`;

    const { listRecentRanges } = await import(
      "@/features/ammo-ledger/catalog/list-recent-ranges/list-recent-ranges"
    );
    const { listRecentCounterparties } = await import(
      "@/features/ammo-ledger/catalog/list-recent-counterparties/list-recent-counterparties"
    );
    const expectedMasters = [0, 9, 8, 7, 6, 5, 4, 3].map((index) => masters[index]);
    const expectedRanges = expectedMasters.map((master) => ({
      id: master.rangeId,
      name: master.name,
      address: master.address,
      catalogId: master.catalogId,
    }));
    const expectedCounterparties = expectedMasters.map((master) => ({
      id: master.counterpartyId,
      name: master.name,
      address: master.address,
      catalogId: master.catalogId,
    }));
    expect(await listRecentRanges({ userId: fixture.userId })).toEqual(expectedRanges);
    expect(await listRecentCounterparties({ userId: fixture.userId })).toEqual(
      expectedCounterparties,
    );
    expect(await listRecentRanges({ userId: fixture.userId, limit: 3 })).toEqual(
      expectedRanges.slice(0, 3),
    );
    expect(await listRecentCounterparties({ userId: fixture.userId, limit: 3 })).toEqual(
      expectedCounterparties.slice(0, 3),
    );
  });

  it("3001件をbind数上限内で保存し、全帳簿の入力順とtransaction対応を保つ", async () => {
    const fixture = await seedLedger({ stock: 3001 });
    const entries = Array.from({ length: 3001 }, (_, index) => ({
      ...consumeInput({ fixture }),
      ledgerNote: `entry-${index}`,
    }));

    await expect(createBulkTransactionsAction({ entries })).resolves.toEqual({
      ok: true,
      createdCount: 3001,
      redirectPath: "/lab/ammo-ledger/ledger?purpose=shooting",
    });
    expect(await savedCounts(fixture)).toEqual({ transactions: 3001, entries: 3001 });
    const rows = await sql`select e.ledger_note, e.day_order, e.quantity, t.computed_rounds,
      e.ammo_type_id = t.ammo_type_id and e.user_id = t.user_id as linked
      from ammo_ledger_entry e join ammo_transaction t on e.transaction_id = t.id
      where e.user_id = ${fixture.userId} order by e.day_order`;
    expect(rows).toEqual(
      entries.map((entry, index) => ({
        ledger_note: entry.ledgerNote,
        day_order: index,
        quantity: 1,
        computed_rounds: 1,
        linked: true,
      })),
    );
  });

  it("同じ一括登録内の譲受を後続消費に充当する", async () => {
    const fixture = await seedLedger({ stock: 0 });
    const acquire = {
      inputKind: "acquire",
      purpose: "shooting",
      occurredOn: "2026-09-10",
      ammoTypeId: fixture.ammoTypeId,
      counterpartyId: fixture.counterpartyId,
      boxCount: 1,
      looseRounds: 0,
    };

    await expect(
      createBulkTransactionsAction({ entries: [acquire, consumeInput({ fixture, quantity: 25 })] }),
    ).resolves.toMatchObject({ ok: true, createdCount: 2 });
    const rows = await sql`select category, day_order, quantity from ammo_ledger_entry
      where user_id = ${fixture.userId} and transaction_id is not null order by day_order`;
    expect(rows).toEqual([
      { category: "acquire", day_order: 0, quantity: 25 },
      { category: "consume", day_order: 1, quantity: 25 },
    ]);
  });

  it("一括消費で在庫が不足した場合は両テーブルとも保存しない", async () => {
    const fixture = await seedLedger({ stock: 10 });
    await expect(
      createBulkTransactionsAction({
        entries: [consumeInput({ fixture, quantity: 6 }), consumeInput({ fixture, quantity: 6 })],
      }),
    ).resolves.toEqual({
      ok: false,
      error: "12番・散弾の在庫が不足しています（射撃用、2026/09/10時点で残り4発、出庫6発）",
      shortage: { purpose: "shooting", occurredOn: "2026-09-10" },
    });
    expect(await savedCounts(fixture)).toEqual({ transactions: 0, entries: 0 });
  });

  it("ロック期間への登録を拒否して両テーブルを維持する", async () => {
    const fixture = await seedLedger({ stock: 10 });
    await sql`insert into ammo_ledger_lock_event (id, user_id, event_kind, locked_through)
      values (${crypto.randomUUID()}, ${fixture.userId}, 'lock', '2026-09-10')`;
    const result = await createBulkTransactionsAction({ entries: [consumeInput({ fixture })] });
    expect(result).toMatchObject({ ok: false });
    expect(result).toHaveProperty("error", expect.stringContaining("ロック"));
    expect(await savedCounts(fixture)).toEqual({ transactions: 0, entries: 0 });
  });

  it("帳簿の第2batchでDB制約違反が起きた場合は先行batchも全件rollbackする", async () => {
    const fixture = await seedLedger({ stock: 501 });
    await sql`alter table ammo_ledger_entry add constraint ammo_integration_failure
      check (ledger_note is distinct from '__integration_fail__')`;
    try {
      const entries = Array.from({ length: 501 }, (_, index) => ({
        ...consumeInput({ fixture }),
        ledgerNote: index === 500 ? "__integration_fail__" : "valid",
      }));
      await expect(createBulkTransactionsAction({ entries })).rejects.toMatchObject({
        cause: { code: "23514", constraint_name: "ammo_integration_failure" },
      });
      expect(await savedCounts(fixture)).toEqual({ transactions: 0, entries: 0 });
      const [opening] = await sql`select quantity from ammo_ledger_entry
        where user_id = ${fixture.userId}`;
      expect(opening).toEqual({ quantity: 501 });
    } finally {
      await sql`alter table ammo_ledger_entry drop constraint ammo_integration_failure`;
    }
  });

  it("並列の消費登録はadvisory lockで直列化し、負在庫を作らない", async () => {
    const fixture = await seedLedger({ stock: 10 });
    const input = { entries: [consumeInput({ fixture, quantity: 6 })] };
    const results = await Promise.all([
      createBulkTransactionsAction(input),
      createBulkTransactionsAction(input),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toEqual([
      {
        ok: false,
        error: "12番・散弾の在庫が不足しています（射撃用、2026/09/10時点で残り4発、出庫6発）",
        shortage: { purpose: "shooting", occurredOn: "2026-09-10" },
      },
    ]);
    expect(await savedCounts(fixture)).toEqual({ transactions: 1, entries: 1 });
  });

  it.each([
    { field: "ammoTypeId", error: "1件目: 弾種が見つかりません" },
    { field: "gunId", error: "1件目: 銃が見つかりません" },
    { field: "rangeId", error: "1件目: 射撃場が見つかりません" },
  ] as const)("他ユーザーの $field を拒否して保存しない", async ({ field, error }) => {
    const otherUser = await seedLedger({ stock: 10 });
    const fixture = await seedLedger({ stock: 10 });
    await expect(
      createBulkTransactionsAction({
        entries: [{ ...consumeInput({ fixture }), [field]: otherUser[field] }],
      }),
    ).resolves.toEqual({ ok: false, error });
    expect(await savedCounts(fixture)).toEqual({ transactions: 0, entries: 0 });
    expect(await savedCounts(otherUser)).toEqual({ transactions: 0, entries: 0 });
  });

  it("画面で決めた記録 ID の再送は二重登録せず、保存済みの行を返す", async () => {
    const fixture = await seedLedger({ stock: 10 });
    const ledgerEntryId = crypto.randomUUID();
    const input = { ...consumeInput({ fixture, quantity: 3 }), ledgerEntryId };

    const first = await createTransactionAction(input);
    // 応答が失われた後に、利用者が数量を変えて入力し直したケースを想定する。
    const retried = await createTransactionAction({ ...input, looseRounds: 5 });

    expect(first).toMatchObject({ ok: true, alreadySaved: false, entry: { id: ledgerEntryId } });
    expect(retried).toMatchObject({
      ok: true,
      alreadySaved: true,
      entry: { id: ledgerEntryId, quantity: 3 },
    });
    expect(await savedCounts(fixture)).toEqual({ transactions: 1, entries: 1 });
  });

  it("同じ記録 ID の同時送信も advisory lock で1件だけ保存する", async () => {
    const fixture = await seedLedger({ stock: 10 });
    const input = { ...consumeInput({ fixture, quantity: 2 }), ledgerEntryId: crypto.randomUUID() };

    const results = await Promise.all([
      createTransactionAction(input),
      createTransactionAction(input),
    ]);

    expect(results.map((result) => result.ok && result.alreadySaved).sort()).toEqual([false, true]);
    expect(await savedCounts(fixture)).toEqual({ transactions: 1, entries: 1 });
  });

  it("他ユーザーの記録 ID を指定しても、その記録を返さず保存もしない", async () => {
    const otherUser = await seedLedger({ stock: 10 });
    const otherResult = await createTransactionAction({
      ...consumeInput({ fixture: otherUser }),
      ledgerEntryId: crypto.randomUUID(),
    });
    expect(otherResult.ok).toBe(true);
    const otherEntryId = otherResult.ok ? otherResult.entry.id : "";

    const fixture = await seedLedger({ stock: 10 });
    await expect(
      createTransactionAction({ ...consumeInput({ fixture }), ledgerEntryId: otherEntryId }),
    ).resolves.toEqual({ ok: false, error: "この記録は保存できません。入力し直してください" });
    expect(await savedCounts(fixture)).toEqual({ transactions: 0, entries: 0 });
  });

  it("記録 ID が UUID でなければ保存しない", async () => {
    const fixture = await seedLedger({ stock: 10 });
    await expect(
      createTransactionAction({ ...consumeInput({ fixture }), ledgerEntryId: "not-a-uuid" }),
    ).resolves.toEqual({ ok: false, error: "入力内容を確認してください" });
    expect(await savedCounts(fixture)).toEqual({ transactions: 0, entries: 0 });
  });

  it("並び替えは保存した並び順を返し、帳簿の並び順と一致する", async () => {
    const fixture = await seedLedger({ stock: 10 });
    const first = await createTransactionAction(consumeInput({ fixture, quantity: 1 }));
    const second = await createTransactionAction(consumeInput({ fixture, quantity: 2 }));
    if (!first.ok || !second.ok) throw new Error("seed failed");

    const result = await reorderLedgerEntryAction({
      ledgerEntryId: second.entry.id,
      direction: "up",
    });

    const rows = await sql`
      select id, day_order from ammo_ledger_entry
      where id in ${sql([first.entry.id, second.entry.id])}`;
    expect(result).toEqual({
      ok: true,
      dayOrders: expect.arrayContaining(
        rows.map((row) => ({ id: row.id as string, dayOrder: row.day_order as number })),
      ),
    });
    expect(result.ok && result.dayOrders).toHaveLength(2);
    const order = Object.fromEntries(rows.map((row) => [row.id, row.day_order]));
    expect(order[second.entry.id]).toBeLessThan(order[first.entry.id]);
  });

  it("狩猟者登録の無許可譲受票で、譲受許可のない狩猟用の譲受を保存できる", async () => {
    const fixture = await seedLedger({ stock: 0 });
    const huntingAcquire = {
      inputKind: "acquire" as const,
      purpose: "hunting" as const,
      occurredOn: "2026-11-10",
      ammoTypeId: fixture.ammoTypeId,
      counterpartyId: fixture.counterpartyId,
      outerBoxCount: 0,
      boxCount: 2,
      looseRounds: 0,
    };

    await expect(createTransactionAction(huntingAcquire)).resolves.toMatchObject({ ok: false });
    await expect(
      createUnlicensedAcquisitionQuotaAction({
        ledgerPurpose: "shooting",
        startsOn: "2026-10-15",
        endsOn: "2027-04-15",
      }),
    ).resolves.toMatchObject({ ok: false });

    await expect(
      createUnlicensedAcquisitionQuotaAction({
        ledgerPurpose: "hunting",
        startsOn: "2026-10-15",
        endsOn: "2027-04-15",
        memo: "東京都",
      }),
    ).resolves.toEqual({ ok: true });

    const permits = await sql`
      select p.kind, p.ledger_purpose, p.name, p.permit_purpose, p.granted_on, p.expires_on,
        p.quantity, p.memo,
        (select string_agg(e.event_kind || ':' || e.occurred_on || ':' || e.quantity, ',' order by e.event_kind)
          from ammo_permit_event e where e.permit_id = p.id) as events
      from ammo_acquisition_permit p where p.user_id = ${fixture.userId} order by p.kind`;
    expect(permits).toEqual([
      // 既存の許可は列の既定値で譲受許可のまま
      expect.objectContaining({ kind: "permit", ledger_purpose: "shooting" }),
      {
        kind: "unlicensed",
        ledger_purpose: "hunting",
        name: "無許可譲受票",
        permit_purpose: "狩猟（鳥獣の捕獲）",
        granted_on: "2026-10-15",
        expires_on: "2027-04-15",
        quantity: 300,
        memo: "東京都",
        events: "expiry:2027-04-15:0,grant:2026-10-15:300",
      },
    ]);

    await expect(createTransactionAction(huntingAcquire)).resolves.toMatchObject({
      ok: true,
      entry: { category: "acquire", purpose: "hunting", quantity: 50 },
    });
  });

  it("射撃場を選んで記録した消費は、射撃場を改名しても帳簿行で射撃場での消費と分かり、射撃場を削除すると分からなくなる", async () => {
    const fixture = await seedLedger({ stock: 0 });
    await sql`insert into ammo_ledger_entry
      (id, user_id, category, purpose, occurred_on, day_order, ammo_type_id, ammo_type_name, quantity)
      values (${`hunting-opening-${fixture.userId}`}, ${fixture.userId}, 'carryover', 'hunting',
        '2026-01-01', 0, ${fixture.ammoTypeId}, '12番・散弾', 100)`;
    const huntingConsume = {
      inputKind: "consume" as const,
      purpose: "hunting" as const,
      occurredOn: "2026-09-10",
      ammoTypeId: fixture.ammoTypeId,
      gunId: fixture.gunId,
      outerBoxCount: 0,
      boxCount: 0,
      looseRounds: 10,
    };
    const atRange = await createTransactionAction({ ...huntingConsume, rangeId: fixture.rangeId });
    const inField = await createTransactionAction({ ...huntingConsume, location: "射撃場 東京都" });
    expect(atRange).toMatchObject({ ok: true, entry: { recordedAtRange: true } });
    expect(inField).toMatchObject({ ok: true, entry: { recordedAtRange: false } });
    if (!atRange.ok || !inField.ok) throw new Error("消費を保存できませんでした");

    const { loadAmmoLedgerWorkspace } = await import(
      "@/features/ammo-ledger/workspace/load-ammo-ledger-workspace/load-ammo-ledger-workspace"
    );
    const recordedAtRangeById = async () =>
      Object.fromEntries(
        (await loadAmmoLedgerWorkspace({ userId: fixture.userId })).entries.map((entry) => [
          entry.id,
          entry.recordedAtRange,
        ]),
      );

    await sql`update ammo_range set name = '改名した射撃場', address = '千葉県'
      where id = ${fixture.rangeId}`;
    expect(await recordedAtRangeById()).toMatchObject({
      [atRange.entry.id]: true,
      [inField.entry.id]: false,
      [`hunting-opening-${fixture.userId}`]: false,
    });

    await sql`delete from ammo_range where id = ${fixture.rangeId}`;
    expect(await recordedAtRangeById()).toMatchObject({ [atRange.entry.id]: false });
  });

  describe("譲受許可の返納日", () => {
    // 期限前に使い切った許可、残りを残して期限切れの許可、有効中の許可、期限切れの無許可譲受票
    async function seedPermits() {
      const fixture = await seedLedger({ stock: 0 });
      const ids = {
        usedUp: `used-up-${fixture.userId}`,
        expired: `expired-${fixture.userId}`,
        active: `active-${fixture.userId}`,
        quota: `quota-${fixture.userId}`,
      };
      await sql`insert into ammo_acquisition_permit
        (id, user_id, ledger_purpose, kind, name, permit_purpose, granted_on, expires_on, quantity)
        values
          (${ids.usedUp}, ${fixture.userId}, 'hunting', 'permit', 'test', 'test', '2025-04-01', '2026-03-31', 50),
          (${ids.expired}, ${fixture.userId}, 'pest_control', 'permit', 'test', 'test', '2025-04-01', '2026-03-31', 50),
          (${ids.active}, ${fixture.userId}, 'pest_control', 'permit', 'test', 'test', '2026-04-01', '2099-03-31', 50),
          (${ids.quota}, ${fixture.userId}, 'hunting', 'unlicensed', '無許可譲受票', 'test', '2025-10-15', '2026-04-15', 300)`;
      for (const [permitId, purpose, quantity, expiresOn, grantedOn] of [
        [ids.usedUp, "hunting", 50, "2026-03-31", "2025-04-01"],
        [ids.expired, "pest_control", 50, "2026-03-31", "2025-04-01"],
        [ids.active, "pest_control", 50, "2099-03-31", "2026-04-01"],
        [ids.quota, "hunting", 300, "2026-04-15", "2025-10-15"],
      ] as const) {
        await sql`insert into ammo_permit_event
          (id, user_id, permit_id, purpose, event_kind, occurred_on, quantity)
          values
            (${`${permitId}-grant`}, ${fixture.userId}, ${permitId}, ${purpose}, 'grant', ${grantedOn}, ${quantity}),
            (${`${permitId}-expiry`}, ${fixture.userId}, ${permitId}, ${purpose}, 'expiry', ${expiresOn}, 0)`;
      }
      // 期限の早い許可から差し引くため、狩猟用の50発は使い切りの許可に充てる
      await sql`insert into ammo_ledger_entry
        (id, user_id, category, purpose, occurred_on, day_order, ammo_type_id, ammo_type_name, quantity)
        values (${`acquire-${fixture.userId}`}, ${fixture.userId}, 'acquire', 'hunting', '2025-09-01', 0,
          ${fixture.ammoTypeId}, '12番・散弾', 50)`;
      return { fixture, ids };
    }

    async function readReturnedOn({ id }: { id: string }) {
      const [row] = await sql`select returned_on from ammo_acquisition_permit where id = ${id}`;
      return row?.returned_on ?? null;
    }

    it("期限切れの譲受許可と無許可譲受票に返納日を記録し、取り消せる", async () => {
      const { ids } = await seedPermits();

      await expect(
        updateAcquisitionPermitReturnAction({ id: ids.expired, returnedOn: "2026-04-10" }),
      ).resolves.toEqual({ ok: true });
      await expect(
        updateAcquisitionPermitReturnAction({ id: ids.quota, returnedOn: "2026-04-20" }),
      ).resolves.toEqual({ ok: true });
      expect(await readReturnedOn({ id: ids.expired })).toBe("2026-04-10");
      expect(await readReturnedOn({ id: ids.quota })).toBe("2026-04-20");

      await expect(
        updateAcquisitionPermitReturnAction({ id: ids.quota, returnedOn: null }),
      ).resolves.toEqual({ ok: true });
      expect(await readReturnedOn({ id: ids.quota })).toBeNull();
    });

    it("使い切った許可は返納を記録しないが、記録済みの返納は日付を直せて、取り消せる", async () => {
      const { ids } = await seedPermits();

      await expect(
        updateAcquisitionPermitReturnAction({ id: ids.usedUp, returnedOn: "2026-04-10" }),
      ).resolves.toEqual({
        ok: false,
        error: "返納を記録できるのは、残りを残して期限が切れた許可だけです",
      });
      expect(await readReturnedOn({ id: ids.usedUp })).toBeNull();

      // 以前の版で記録した返納
      await sql`update ammo_acquisition_permit set returned_on = '2026-04-10' where id = ${ids.usedUp}`;
      await expect(
        updateAcquisitionPermitReturnAction({ id: ids.usedUp, returnedOn: "2026-04-11" }),
      ).resolves.toEqual({ ok: true });
      expect(await readReturnedOn({ id: ids.usedUp })).toBe("2026-04-11");

      await expect(
        updateAcquisitionPermitReturnAction({ id: ids.usedUp, returnedOn: null }),
      ).resolves.toEqual({ ok: true });
      expect(await readReturnedOn({ id: ids.usedUp })).toBeNull();
    });

    it("有効中の許可・使い切りの許可・範囲外の日付・他人の許可には記録しない", async () => {
      const { fixture, ids } = await seedPermits();
      const tomorrow = new Date(`${getTokyoIsoDate()}T00:00:00Z`);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);

      for (const input of [
        { id: ids.active, returnedOn: "2026-04-10" },
        { id: ids.usedUp, returnedOn: "2026-04-10" },
        { id: ids.expired, returnedOn: "2025-03-31" },
        { id: ids.expired, returnedOn: tomorrow.toISOString().slice(0, 10) },
        { id: ids.expired, returnedOn: "2026/04/10" },
      ]) {
        await expect(updateAcquisitionPermitReturnAction(input)).resolves.toMatchObject({
          ok: false,
        });
      }

      // seedLedger は認証の利用者を新しい利用者に切り替える
      await seedLedger({ stock: 0 });
      await expect(
        updateAcquisitionPermitReturnAction({ id: ids.expired, returnedOn: "2026-04-10" }),
      ).resolves.toMatchObject({ ok: false, error: "許可が見つかりません" });

      const rows = await sql`select returned_on from ammo_acquisition_permit
        where user_id = ${fixture.userId} and returned_on is not null`;
      expect(rows).toEqual([]);
    });
  });
});
