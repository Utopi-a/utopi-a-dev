import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { blogComment, blogDeletedPost, blogPost, blogRevision } from "@/db/schema/blog";
import type {
  BlogActor,
  BlogContent,
  BlogPostKind,
  BlogResult,
  OwnerActor,
  PublisherActor,
} from "@/features/blog/model";
import { insertPost } from "./insert-post";
import { findPublishError, publishRevision } from "./publish-revision";
import { getRevisionContent } from "./read-posts";
import {
  dropPreviousAutosave,
  lockPost,
  postNotFound,
  revisionConflict,
  type SavedPost,
  writeRevision,
} from "./write-revision";

export { publishShort } from "./publish-short";
export {
  getPost,
  getPublishedContent,
  getRevisionContent,
  listPosts,
  listRevisions,
} from "./read-posts";
export type { SavedPost } from "./write-revision";

const savedPostColumns = {
  postId: blogPost.id,
  slug: blogPost.slug,
  revision: blogPost.revision,
};

function toContent(post: typeof blogPost.$inferSelect): BlogContent {
  return {
    title: post.title,
    excerpt: post.excerpt ?? "",
    body: post.body ?? "",
    tags: post.tags,
  };
}

/** id を呼び出し側が決めるので、同じ id の再送は 1 件にまとまる。 */
export async function createPost({
  actor,
  id,
  kind,
  content,
  sourcePostId,
}: {
  actor: BlogActor;
  id: string;
  kind: BlogPostKind;
  content: BlogContent;
  sourcePostId?: string;
}): Promise<BlogResult<SavedPost>> {
  return db.transaction(async (tx) => {
    if (sourcePostId && !(await lockPost({ tx, postId: sourcePostId, userId: actor.userId }))) {
      return { ok: false, code: "not-found", error: "元の原稿が見つかりません" };
    }
    const result = await insertPost({ tx, actor, id, kind, content, sourcePostId });
    if (!result.ok) return result;
    const { slug, revision } = result.value.post;
    return { ok: true, value: { postId: id, slug, revision } };
  });
}

/** 持ち主が編集した下書きをエージェントが上書きしようとしたときは forbidden。改稿案を使う。 */
export async function saveDraft({
  actor,
  postId,
  expectedRevision,
  content,
}: {
  actor: BlogActor;
  postId: string;
  expectedRevision: number;
  content: BlogContent;
}): Promise<BlogResult<SavedPost>> {
  return db.transaction(async (tx) => {
    if (actor.type === "agent") {
      const post = await lockPost({ tx, postId, userId: actor.userId });
      if (!post) return postNotFound;
      const [latest] = await tx
        .select({ origin: blogRevision.origin })
        .from(blogRevision)
        .where(and(eq(blogRevision.postId, postId), eq(blogRevision.number, post.revision)));
      if (post.publishedAt || latest?.origin !== "agent") {
        return {
          ok: false,
          code: "forbidden",
          error: "持ち主が編集または公開した原稿は直接書き換えられません。改稿案を使ってください。",
          currentRevision: post.revision,
        };
      }
    }
    const saved = await writeRevision({
      tx,
      actor,
      postId,
      expectedRevision,
      content,
      origin: actor.type,
    });
    if (actor.type === "owner" && saved.ok && saved.value.revision > expectedRevision) {
      await dropPreviousAutosave({ tx, postId, number: expectedRevision });
    }
    return saved;
  });
}

function isUniqueViolation(error: unknown) {
  const cause = error instanceof Error ? error.cause : undefined;
  return cause instanceof Error && "code" in cause && cause.code === "23505";
}

export async function changeSlug({
  owner,
  postId,
  slug,
}: {
  owner: OwnerActor;
  postId: string;
  slug: string;
}): Promise<BlogResult<SavedPost>> {
  const ownPost = and(eq(blogPost.id, postId), eq(blogPost.userId, owner.userId));
  try {
    const [changed] = await db
      .update(blogPost)
      .set({ slug })
      .where(and(ownPost, isNull(blogPost.publishedAt)))
      .returning(savedPostColumns);
    if (changed) return { ok: true, value: changed };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    return { ok: false, code: "invalid", error: "この URL は別の原稿で使っています" };
  }
  const [post] = await db.select(savedPostColumns).from(blogPost).where(ownPost);
  if (!post) return postNotFound;
  if (post.slug === slug) return { ok: true, value: post };
  return { ok: false, code: "invalid", error: "一度公開した原稿の URL は変えられません" };
}

export async function publishPost({
  owner,
  postId,
  expectedRevision,
}: {
  owner: PublisherActor;
  postId: string;
  expectedRevision: number;
}): Promise<BlogResult<SavedPost>> {
  return db.transaction(async (tx) => {
    const post = await lockPost({ tx, postId, userId: owner.userId });
    if (!post) return postNotFound;
    if (post.revision !== expectedRevision) {
      return revisionConflict({ currentRevision: post.revision });
    }
    const publishError = await findPublishError({
      tx,
      userId: owner.userId,
      kind: post.kind,
      content: toContent(post),
    });
    if (publishError) return publishError;
    await publishRevision({ tx, postId, number: post.revision });
    return { ok: true, value: { postId, slug: post.slug, revision: post.revision } };
  });
}

export async function withdrawPost({
  owner,
  postId,
  expectedRevision,
}: {
  owner: PublisherActor;
  postId: string;
  expectedRevision: number;
}): Promise<BlogResult<SavedPost>> {
  return db.transaction(async (tx) => {
    const post = await lockPost({ tx, postId, userId: owner.userId });
    if (!post) return postNotFound;
    if (post.revision !== expectedRevision) {
      return revisionConflict({ currentRevision: post.revision });
    }
    await tx.update(blogPost).set({ publishedRevisionId: null }).where(eq(blogPost.id, postId));
    return { ok: true, value: { postId, slug: post.slug, revision: post.revision } };
  });
}

/** 公開した直後の取り消し。別の画面で更新が公開されていたら、その版を巻き込まないよう何もしない。 */
export async function undoPublish({
  owner,
  postId,
  publishedRevision,
}: {
  owner: OwnerActor;
  postId: string;
  publishedRevision: number;
}): Promise<BlogResult<SavedPost>> {
  return db.transaction(async (tx) => {
    const post = await lockPost({ tx, postId, userId: owner.userId });
    if (!post) return postNotFound;
    if (post.publishedRevisionId) {
      const [published] = await tx
        .select({ number: blogRevision.number })
        .from(blogRevision)
        .where(eq(blogRevision.id, post.publishedRevisionId));
      if (published?.number !== publishedRevision) {
        return {
          ok: false,
          code: "conflict",
          error: "別の画面で更新が公開されています。原稿を開いて確かめてください。",
          currentRevision: post.revision,
        };
      }
      await tx.update(blogPost).set({ publishedRevisionId: null }).where(eq(blogPost.id, postId));
    }
    return { ok: true, value: { postId, slug: post.slug, revision: post.revision } };
  });
}

/** 版・メモ・改稿案・クリック数も一緒に消え、元に戻せない。公開中の原稿は取り下げてからでないと消せない。 */
export async function deletePost({
  owner,
  postId,
  expectedRevision,
  expectedPublished,
}: {
  owner: PublisherActor;
  postId: string;
  expectedRevision: number;
  /** 呼び出し側から見て公開中かどうか。false のときだけ削除する */
  expectedPublished: boolean;
}): Promise<BlogResult<null>> {
  return db.transaction(async (tx) => {
    const post = await lockPost({ tx, postId, userId: owner.userId });
    if (!post) return postNotFound;
    if (post.revision !== expectedRevision) {
      return revisionConflict({ currentRevision: post.revision });
    }
    if (post.publishedRevisionId || expectedPublished) {
      return {
        ok: false,
        code: "invalid",
        error: "公開中の原稿は削除できません。先に公開を取り下げてください。",
        currentRevision: post.revision,
      };
    }
    await tx.insert(blogDeletedPost).values({ id: postId });
    await tx.delete(blogPost).where(eq(blogPost.id, postId));
    return { ok: true, value: null };
  });
}

/** 過去の版の中身で新しい版を作る。履歴は消えない。 */
export async function restoreRevision({
  owner,
  postId,
  revisionId,
  expectedRevision,
}: {
  owner: OwnerActor;
  postId: string;
  revisionId: string;
  expectedRevision: number;
}): Promise<BlogResult<SavedPost>> {
  // 写しは書き換わらないので、transaction の外で読んでよい
  const content = await getRevisionContent({ owner, postId, revisionId });
  if (!content.ok) return content;
  return db.transaction((tx) =>
    writeRevision({
      tx,
      actor: owner,
      postId,
      expectedRevision,
      content: content.value,
      origin: "restore",
    }),
  );
}

/** 短文から記事の下書きを作り、エージェントへの依頼を修正メモとして残す。元の短文は変えない。 */
export async function expandShort({
  owner,
  postId,
  id,
  request,
}: {
  owner: OwnerActor;
  postId: string;
  id: string;
  request: string;
}): Promise<BlogResult<SavedPost>> {
  return db.transaction(async (tx) => {
    const short = await lockPost({ tx, postId, userId: owner.userId });
    if (!short) return postNotFound;
    if (short.kind !== "short") {
      return { ok: false, code: "invalid", error: "記事にできるのは短文だけです" };
    }
    const result = await insertPost({
      tx,
      actor: owner,
      id,
      kind: "article",
      content: toContent(short),
      sourcePostId: postId,
    });
    if (!result.ok) return result;
    const { post, isNew } = result.value;
    if (isNew) {
      await tx
        .insert(blogComment)
        .values({ id: crypto.randomUUID(), postId: id, revision: post.revision, body: request });
    }
    return { ok: true, value: { postId: id, slug: post.slug, revision: post.revision } };
  });
}
