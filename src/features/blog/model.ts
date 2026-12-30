import type { BlogProductLink, blogRevision } from "@/db/schema/blog";

export type BlogPostKind = "article" | "short";

export type BlogContent = {
  title: string;
  excerpt: string;
  body: string;
  tags: string[];
};

declare const actorBrand: unique symbol;

/** ログイン中の持ち主。改稿案の採否にはこれが要る。 */
export type OwnerActor = {
  readonly type: "owner";
  readonly userId: string;
  readonly [actorBrand]: true;
};

/** 接続済みのエージェント。 */
export type AgentActor = {
  readonly type: "agent";
  readonly userId: string;
  readonly tokenId: string;
  readonly canPublish?: boolean;
  readonly [actorBrand]: true;
};

export type PublisherActor = OwnerActor | (AgentActor & { readonly canPublish: true });

export type BlogActor = OwnerActor | AgentActor;

export type BlogErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "not-found"
  /** expectedRevision が現在の版と違う。読み直してからやり直す */
  | "conflict"
  /** 改稿案の元になった版より下書きが進んでいる */
  | "stale"
  | "invalid"
  | "unavailable";

export type BlogFailure = {
  ok: false;
  code: BlogErrorCode;
  error: string;
  currentRevision?: number;
};

export type BlogResult<T> = { ok: true; value: T } | BlogFailure;

export type BlogComment = {
  id: string;
  revision: number;
  blockIndex: number | null;
  quote: string;
  body: string;
  createdAt: string;
  resolvedAt: string | null;
};

export type BlogProposal = BlogContent & {
  id: string;
  baseRevision: number;
  note: string;
  commentIds: string[];
  agentName: string | null;
  createdAt: string;
};

export type BlogRevisionSummary = {
  id: string;
  number: number;
  title: string;
  origin: (typeof blogRevision.$inferSelect)["origin"];
  createdAt: string;
  isPublished: boolean;
};

export type BlogPostSummary = {
  id: string;
  kind: BlogPostKind;
  slug: string;
  title: string;
  /** 題名の無い短文を一覧で見分けるための、本文の書き出し */
  lead: string;
  revision: number;
  updatedAt: string;
  publishedAt: string | null;
  isPublished: boolean;
  hasUnpublishedChanges: boolean;
  openCommentCount: number;
  pendingProposalCount: number;
};

/** 管理画面と CLI が見る 1 件分。下書きを含むので公開側へ渡さない。 */
export type BlogPostDetail = BlogContent &
  Omit<BlogPostSummary, "lead" | "openCommentCount" | "pendingProposalCount"> & {
    sourcePostId: string | null;
    comments: BlogComment[];
    /** 採否を決めていない改稿案だけ */
    proposals: BlogProposal[];
  };

export type PublicPostSummary = {
  id: string;
  kind: BlogPostKind;
  slug: string;
  title: string;
  excerpt: string;
  tags: string[];
  /** 短文は一覧に全文を出すので本文を持つ。記事は null */
  shortBody: string | null;
  publishedAt: string;
  updatedAt: string;
};

export type PublicPost = Omit<PublicPostSummary, "shortBody"> & {
  body: string;
  assetIds: string[];
  productIds: string[];
};

export type ExternalPost = {
  url: string;
  source: "zenn" | "note";
  title: string;
  publishedAt: string;
};

export type BlogImage = {
  id: string;
  width: number;
  height: number;
  /** 配信できる幅。小さい順 */
  widths: number[];
};

export type BlogProduct = {
  id: string;
  name: string;
  description: string;
  image: BlogImage | null;
  links: BlogProductLink[];
  isArchived: boolean;
};
