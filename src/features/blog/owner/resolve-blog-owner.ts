import { getOwnerEmails } from "@/features/auth/auth-env";
import { getSession } from "@/features/auth/get-session/get-session";
import type { BlogResult, OwnerActor } from "@/features/blog/model";

/** 未公開の原稿を扱ってよい持ち主か。OWNER_EMAILS が空、またはメール未確認なら誰も通さない。 */
export async function resolveBlogOwner(): Promise<BlogResult<OwnerActor>> {
  const session = await getSession();
  if (!session) {
    return {
      ok: false,
      code: "unauthenticated",
      error: "ログインの有効期限が切れました。ログインし直してください。",
    };
  }
  const { id, email, emailVerified } = session.user;
  if (!emailVerified || !getOwnerEmails().includes(email.toLowerCase())) {
    return { ok: false, code: "forbidden", error: "このアカウントではブログを管理できません。" };
  }
  return { ok: true, value: { type: "owner", userId: id } as OwnerActor };
}
