import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

const emptyTextArray = sql`'{}'::text[]`;

/**
 * 記事の現在の下書き。title・excerpt・body・tags は下書きの列なので、公開側から読まない。
 * 公開中かどうかは publishedRevisionId だけで決まる（publishedAt は最初に公開した日時で、取り下げても残る）。
 */
export const blogPost = pgTable(
  "blog_post",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    excerpt: text("excerpt"),
    body: text("body"),
    publishedAt: timestamp("published_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    kind: text("kind", { enum: ["article", "short"] })
      .notNull()
      .default("article"),
    tags: text("tags").array().notNull().default(emptyTextArray),
    revision: integer("revision").notNull().default(1),
    publishedRevisionId: text("published_revision_id").references(
      (): AnyPgColumn => blogRevision.id,
    ),
    publishedUpdatedAt: timestamp("published_updated_at"),
    sourcePostId: text("source_post_id").references((): AnyPgColumn => blogPost.id, {
      onDelete: "set null",
    }),
  },
  (table) => [index("blog_post_published_idx").on(table.publishedAt)],
);

/** 保存のたびに残す原稿の写し。公開側が読むのは、公開中として指された写しだけ。 */
export const blogRevision = pgTable(
  "blog_revision",
  {
    id: text("id").primaryKey(),
    postId: text("post_id")
      .notNull()
      .references((): AnyPgColumn => blogPost.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    excerpt: text("excerpt").notNull(),
    body: text("body").notNull(),
    tags: text("tags").array().notNull().default(emptyTextArray),
    // 本文が参照する画像と商品。公開中の写しにある ID だけを公開側へ出すために、保存時に数えておく
    assetIds: text("asset_ids").array().notNull().default(emptyTextArray),
    productIds: text("product_ids").array().notNull().default(emptyTextArray),
    origin: text("origin", { enum: ["owner", "agent", "proposal", "restore"] }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [uniqueIndex("blog_revision_post_number_idx").on(table.postId, table.number)],
);

/** 削除後の再送で同じ短文が再公開されないよう、本文や著者を含まない ID だけを残す。 */
export const blogDeletedPost = pgTable("blog_deleted_post", { id: text("id").primaryKey() });

/** エージェントの接続。秘密の値は端末だけが持ち、ここには SHA-256 だけを置く。 */
export const blogAgentToken = pgTable("blog_agent_token", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  canPublish: boolean("can_publish").notNull().default(false),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
  lastUsedAt: timestamp("last_used_at"),
  revokedAt: timestamp("revoked_at"),
});

export const blogProposal = pgTable(
  "blog_proposal",
  {
    id: text("id").primaryKey(),
    postId: text("post_id")
      .notNull()
      .references(() => blogPost.id, { onDelete: "cascade" }),
    agentTokenId: text("agent_token_id").references(() => blogAgentToken.id, {
      onDelete: "set null",
    }),
    baseRevision: integer("base_revision").notNull(),
    title: text("title").notNull(),
    excerpt: text("excerpt").notNull(),
    body: text("body").notNull(),
    tags: text("tags").array().notNull().default(emptyTextArray),
    note: text("note").notNull().default(""),
    // 反映したときに解決済みにする修正メモ
    commentIds: text("comment_ids").array().notNull().default(emptyTextArray),
    status: text("status", { enum: ["pending", "accepted", "rejected"] })
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    decidedAt: timestamp("decided_at"),
  },
  (table) => [index("blog_proposal_post_idx").on(table.postId, table.status)],
);

/** 段落への修正メモ。原稿が変わっても元の段落を示せるよう、対象の Markdown を写して持つ。 */
export const blogComment = pgTable(
  "blog_comment",
  {
    id: text("id").primaryKey(),
    postId: text("post_id")
      .notNull()
      .references(() => blogPost.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    // 記事全体へのメモは null
    blockIndex: integer("block_index"),
    quote: text("quote").notNull().default(""),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at"),
  },
  (table) => [index("blog_comment_post_idx").on(table.postId)],
);

export type BlogAssetStoredVariant = {
  key: string;
  width: number;
  height: number;
};

/** 記事の画像。保存先は公開ドメイン付きなので、中身は encryptionKey で暗号化して置く。 */
export const blogAsset = pgTable(
  "blog_asset",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // 送信した画像の SHA-256。同じ画像の再送で行を増やさない
    contentHash: text("content_hash").notNull(),
    fileName: text("file_name").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    variants: jsonb("variants").$type<BlogAssetStoredVariant[]>().notNull(),
    encryptionKey: text("encryption_key").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [uniqueIndex("blog_asset_user_hash_idx").on(table.userId, table.contentHash)],
);

export type BlogProductLink = {
  provider: string;
  url: string;
  affiliate: boolean;
};

export const blogProduct = pgTable("blog_product", {
  // 本文に ::product[id] と書くので、持ち主が決める読める名前にする
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  assetId: text("asset_id").references(() => blogAsset.id, { onDelete: "set null" }),
  links: jsonb("links").$type<BlogProductLink[]>().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  archivedAt: timestamp("archived_at"),
});

/** 1 日ごとのクリック数。読んだ人を特定できる値は持たない。 */
export const blogProductClick = pgTable(
  "blog_product_click",
  {
    postId: text("post_id")
      .notNull()
      .references(() => blogPost.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => blogProduct.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.postId, table.productId, table.provider, table.day] })],
);

/** 提携先の管理画面で確定した成果。クリック数から推定せず、持ち主が入力した値だけを置く。 */
export const blogProductOutcome = pgTable(
  "blog_product_outcome",
  {
    productId: text("product_id")
      .notNull()
      .references(() => blogProduct.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    // YYYY-MM
    month: text("month").notNull(),
    orders: integer("orders").notNull(),
    revenueYen: integer("revenue_yen").notNull(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.productId, table.provider, table.month] })],
);

export const blogExternalPost = pgTable("blog_external_post", {
  url: text("url").primaryKey(),
  source: text("source", { enum: ["zenn", "note"] }).notNull(),
  title: text("title").notNull(),
  publishedAt: timestamp("published_at").notNull(),
  // 配信元から消えた記事。行は残し、一覧にだけ出さない
  hiddenAt: timestamp("hidden_at"),
});

export const blogExternalFeed = pgTable("blog_external_feed", {
  source: text("source", { enum: ["zenn", "note"] }).primaryKey(),
  checkedAt: timestamp("checked_at").notNull(),
  succeededAt: timestamp("succeeded_at"),
});
