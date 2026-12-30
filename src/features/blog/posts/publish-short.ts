import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { blogRevision } from "@/db/schema/blog";
import type { BlogContent, BlogFailure, BlogResult, OwnerActor } from "@/features/blog/model";
import { insertPost } from "./insert-post";
import { findPublishError, publishRevision } from "./publish-revision";
import { type BlogTransaction, lockPost, type SavedPost, writeRevision } from "./write-revision";

function changedElsewhere({ currentRevision }: { currentRevision?: number }): BlogFailure {
  return {
    ok: false,
    code: "conflict",
    error: "前に送った短文は投稿済みで、そのあと別の画面で変更されたか取り下げられています",
    currentRevision,
  };
}

/**
 * 短文を作って公開する。公開できない本文では原稿も作らないので、直して同じ id で送り直せる。
 * 公開中の短文の再送は、別の画面での編集を巻き戻さないよう原稿に触れず、body を公開した版を返すだけにする。
 *
 * 結果の分からない送信のあとに本文を直したときは、同じ id で送った本文を unconfirmedBodies に渡す。
 * そのどれかが届いて公開されたまま手付かずのときだけ、body に差し替える。
 */
export async function publishShort({
  owner,
  id,
  body,
  unconfirmedBodies = [],
}: {
  owner: OwnerActor;
  id: string;
  body: string;
  unconfirmedBodies?: string[];
}): Promise<BlogResult<SavedPost>> {
  const content: BlogContent = { title: "", excerpt: "", body, tags: [] };
  return db.transaction(async (tx) => {
    const publishError = await findPublishError({
      tx,
      userId: owner.userId,
      kind: "short",
      content,
    });
    if (publishError) return publishError;
    // 前の送信がまだ処理中でも、同じ id の insert はその commit を待つ
    const result = await insertPost({ tx, actor: owner, id, kind: "short", content });
    if (result.ok && result.value.isNew) {
      const { slug, revision } = result.value.post;
      await publishRevision({ tx, postId: id, number: revision });
      return { ok: true, value: { postId: id, slug, revision } };
    }
    if (unconfirmedBodies.some((unconfirmed) => unconfirmed !== body)) {
      return replaceUntouchedShort({ tx, owner, id, content, unconfirmedBodies });
    }
    if (!result.ok) return result;
    const { post } = result.value;
    if (!post.publishedAt) {
      return {
        ok: false,
        code: "conflict",
        error: "同じ ID の下書きがすでにあります。原稿を開いて公開してください。",
        currentRevision: post.revision,
      };
    }
    if (!post.publishedRevisionId) return changedElsewhere({ currentRevision: post.revision });
    // insertPost が再送とみなすのは、1 版目がこの本文のときだけ
    return { ok: true, value: { postId: id, slug: post.slug, revision: 1 } };
  });
}

async function replaceUntouchedShort({
  tx,
  owner,
  id,
  content,
  unconfirmedBodies,
}: {
  tx: BlogTransaction;
  owner: OwnerActor;
  id: string;
  content: BlogContent;
  unconfirmedBodies: string[];
}): Promise<BlogResult<SavedPost>> {
  const post = await lockPost({ tx, postId: id, userId: owner.userId });
  if (!post) return changedElsewhere({});
  const [published] = await tx
    .select({ number: blogRevision.number })
    .from(blogRevision)
    .where(and(eq(blogRevision.postId, id), eq(blogRevision.id, post.publishedRevisionId ?? "")));
  const isUntouched =
    post.kind === "short" &&
    published?.number === post.revision &&
    !post.title &&
    !post.excerpt &&
    post.tags.length === 0 &&
    // 差し替え済みの本文は、差し替えの応答が届かなかったときの再送
    [content.body, ...unconfirmedBodies].includes(post.body ?? "");
  if (!isUntouched) return changedElsewhere({ currentRevision: post.revision });

  const saved = await writeRevision({
    tx,
    actor: owner,
    postId: id,
    expectedRevision: post.revision,
    content,
    origin: "owner",
  });
  if (saved.ok) await publishRevision({ tx, postId: id, number: saved.value.revision });
  return saved;
}
