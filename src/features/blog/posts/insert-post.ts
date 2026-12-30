import { and, eq } from "drizzle-orm";
import { blogDeletedPost, blogPost, blogRevision } from "@/db/schema/blog";
import type { BlogActor, BlogContent, BlogPostKind, BlogResult } from "@/features/blog/model";
import { type BlogTransaction, insertRevision, lockPost } from "./write-revision";

const SLUG_CHARACTERS = "abcdefghijklmnopqrstuvwxyz0123456789";

function generateSlug() {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" })
    .format(new Date())
    .replaceAll("-", "");
  const suffix = Array.from(
    crypto.getRandomValues(new Uint8Array(6)),
    (value) => SLUG_CHARACTERS[value % SLUG_CHARACTERS.length],
  ).join("");
  return `${day}-${suffix}`;
}

/**
 * 原稿と 1 版目を作る。同じ id の行があれば、1 版目の中身まで同じときだけ再送とみなして今の原稿を返す。
 * 中身の違う再送を成功にすると、書き直した文章が保存されないまま失われる。
 */
export async function insertPost({
  tx,
  actor,
  id,
  kind,
  content,
  sourcePostId = null,
}: {
  tx: BlogTransaction;
  actor: BlogActor;
  id: string;
  kind: BlogPostKind;
  content: BlogContent;
  sourcePostId?: string | null;
}): Promise<BlogResult<{ post: typeof blogPost.$inferSelect; isNew: boolean }>> {
  for (;;) {
    const [inserted] = await tx
      .insert(blogPost)
      .values({ id, userId: actor.userId, slug: generateSlug(), kind, sourcePostId, ...content })
      .onConflictDoNothing()
      .returning();
    if (inserted) {
      // 同じ ID の削除が進行中なら INSERT がその確定を待つので、削除記録はその後で調べる。
      const [deleted] = await tx.select().from(blogDeletedPost).where(eq(blogDeletedPost.id, id));
      if (deleted) {
        await tx.delete(blogPost).where(eq(blogPost.id, id));
        return {
          ok: false,
          code: "conflict",
          error: "削除された原稿です。新しい原稿として作成してください。",
        };
      }
      await insertRevision({ tx, postId: id, number: 1, content, origin: actor.type });
      return { ok: true, value: { post: inserted, isNew: true } };
    }
    const [taken] = await tx
      .select({ userId: blogPost.userId })
      .from(blogPost)
      .where(eq(blogPost.id, id));
    // id が空いているなら、衝突したのは slug
    if (!taken) continue;

    const post = await lockPost({ tx, postId: id, userId: actor.userId });
    const [first] = await tx
      .select()
      .from(blogRevision)
      .where(and(eq(blogRevision.postId, id), eq(blogRevision.number, 1)));
    const isResend =
      post?.kind === kind &&
      first?.title === content.title &&
      first.excerpt === content.excerpt &&
      first.body === content.body &&
      first.tags.join("\n") === content.tags.join("\n");
    if (post && isResend) return { ok: true, value: { post, isNew: false } };
    return {
      ok: false,
      code: "conflict",
      error: "同じ ID の原稿がすでにあります。最新の内容を読み直してください。",
      ...(post && { currentRevision: post.revision }),
    };
  }
}
