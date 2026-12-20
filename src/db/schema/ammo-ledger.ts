import { sql } from "drizzle-orm";
import { integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user } from "./auth";

export const ammoGun = pgTable("ammo_gun", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  gunNumber: text("gun_number").notNull(),
  permitNumber: text("permit_number").notNull(),
  gunType: text("gun_type").notNull(),
  caliber: text("caliber").notNull(),
  purpose: text("purpose"),
  memo: text("memo"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const ammoType = pgTable("ammo_type", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  caliber: text("caliber").notNull(),
  cartridgeType: text("cartridge_type").notNull(),
  classificationConfirmedAt: timestamp("classification_confirmed_at"),
  gaugeNumber: text("gauge_number"),
  roundsPerBox: integer("rounds_per_box").notNull(),
  defaultPurpose: text("default_purpose"),
  memo: text("memo"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const ammoCounterparty = pgTable(
  "ammo_counterparty",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    catalogId: text("catalog_id"),
    name: text("name").notNull(),
    address: text("address").notNull(),
    kind: text("kind").notNull().default("shop"),
    memo: text("memo"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ammo_counterparty_user_catalog_uidx")
      .on(table.userId, table.catalogId)
      .where(sql`${table.catalogId} is not null`),
  ],
);

export const ammoRange = pgTable(
  "ammo_range",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    catalogId: text("catalog_id"),
    name: text("name").notNull(),
    address: text("address").notNull(),
    defaultPurpose: text("default_purpose"),
    memo: text("memo"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ammo_range_user_catalog_uidx")
      .on(table.userId, table.catalogId)
      .where(sql`${table.catalogId} is not null`),
  ],
);

export const ammoCatalogFavorite = pgTable(
  "ammo_catalog_favorite",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    catalogKind: text("catalog_kind").notNull(),
    catalogId: text("catalog_id").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ammo_catalog_favorite_uidx").on(table.userId, table.catalogKind, table.catalogId),
  ],
);

export const ammoAcquisitionPermit = pgTable("ammo_acquisition_permit", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  ledgerPurpose: text("ledger_purpose").notNull(),
  kind: text("kind").notNull().default("permit"),
  name: text("name").notNull(),
  permitPurpose: text("permit_purpose").notNull(),
  grantedOn: text("granted_on").notNull(),
  expiresOn: text("expires_on").notNull(),
  quantity: integer("quantity").notNull(),
  memo: text("memo"),
  /**
   * 残りを残して期限が切れた許可証（警察へ）・無許可譲受票（交付した猟友会支部などへ）を返納した日。
   * 使い切った許可は返納を追わないため記録しない。未返納は null
   */
  returnedOn: text("returned_on"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const ammoPermitEvent = pgTable("ammo_permit_event", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  permitId: text("permit_id").references(() => ammoAcquisitionPermit.id, {
    onDelete: "cascade",
  }),
  purpose: text("purpose").notNull(),
  eventKind: text("event_kind").notNull(),
  occurredOn: text("occurred_on").notNull(),
  quantity: integer("quantity").notNull(),
  memo: text("memo"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const ammoTransaction = pgTable("ammo_transaction", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  inputKind: text("input_kind").notNull(),
  purpose: text("purpose").notNull().default("shooting"),
  occurredOn: text("occurred_on").notNull(),
  ammoTypeId: text("ammo_type_id").references(() => ammoType.id, { onDelete: "restrict" }),
  gunId: text("gun_id").references(() => ammoGun.id, { onDelete: "set null" }),
  rangeId: text("range_id").references(() => ammoRange.id, { onDelete: "set null" }),
  counterpartyId: text("counterparty_id").references(() => ammoCounterparty.id, {
    onDelete: "set null",
  }),
  outerBoxCount: integer("outer_box_count").notNull().default(0),
  boxCount: integer("box_count").notNull().default(0),
  looseRounds: integer("loose_rounds").notNull().default(0),
  computedRounds: integer("computed_rounds"),
  counterpartyName: text("counterparty_name"),
  counterpartyAddress: text("counterparty_address"),
  memo: text("memo"),
  sourceTransactionId: text("source_transaction_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const ammoLedgerProfile = pgTable("ammo_ledger_profile", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  ownerName: text("owner_name").notNull(),
  ownerFurigana: text("owner_furigana"),
  possessionPermitCertificateNumber: text("possession_permit_certificate_number"),
  ownerAddress: text("owner_address"),
  ownerBirthDate: text("owner_birth_date"),
  ownerPhone: text("owner_phone"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const ammoLedgerEntry = pgTable("ammo_ledger_entry", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  transactionId: text("transaction_id").references(() => ammoTransaction.id, {
    onDelete: "set null",
  }),
  category: text("category").notNull(),
  purpose: text("purpose").notNull().default("shooting"),
  occurredOn: text("occurred_on").notNull(),
  ammoTypeId: text("ammo_type_id").references(() => ammoType.id, { onDelete: "restrict" }),
  ammoTypeName: text("ammo_type_name").notNull(),
  ammoCartridgeType: text("ammo_cartridge_type"),
  ammoCaliber: text("ammo_caliber"),
  ammoGaugeNumber: text("ammo_gauge_number"),
  quantity: integer("quantity").notNull(),
  location: text("location"),
  ledgerNote: text("ledger_note"),
  counterpartyName: text("counterparty_name"),
  counterpartyAddress: text("counterparty_address"),
  gunId: text("gun_id").references(() => ammoGun.id, { onDelete: "set null" }),
  gunName: text("gun_name"),
  gunNumber: text("gun_number"),
  gunPermitNumber: text("gun_permit_number"),
  voidedAt: timestamp("voided_at"),
  dayOrder: integer("day_order").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const ammoLedgerLockEvent = pgTable("ammo_ledger_lock_event", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  eventKind: text("event_kind").notNull(),
  lockedThrough: text("locked_through").notNull(),
  reason: text("reason"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
