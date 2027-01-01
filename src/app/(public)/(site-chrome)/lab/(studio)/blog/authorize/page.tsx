import { Button } from "@/components/ui/button";
import { parseAuthorization } from "@/features/blog/mcp/oauth";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";

export const metadata = { title: "ブログへの接続", robots: { index: false, follow: false } };

export default async function Authorize({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const owner = await resolveBlogOwner();
  if (!owner.ok) return <p>{owner.error}</p>;
  const query = await searchParams;
  const client = parseAuthorization(query);
  if (!client) return <p>接続のリクエストが正しくありません。接続元でやり直してください。</p>;
  return (
    <section className="mx-auto max-w-lg space-y-6 py-8">
      <h1 className="text-2xl font-semibold tracking-tight">
        {client.name} にブログへの接続を許可しますか？
      </h1>
      <p>
        非公開の原稿、修正メモ、商品を読み取り、下書きの作成・更新、画像のアップロード、改稿案の提出ができます。
      </p>
      <form action="/api/blog/oauth/approve" method="post" className="space-y-5">
        <input type="hidden" name="userId" value={owner.value.userId} />
        {[
          "response_type",
          "client_id",
          "redirect_uri",
          "code_challenge",
          "code_challenge_method",
          "state",
          "resource",
          "scope",
        ].map((key) =>
          typeof query[key] === "string" ? (
            <input key={key} type="hidden" name={key} value={query[key]} />
          ) : null,
        )}
        <label className="flex items-start gap-3 rounded-lg border p-4">
          <input className="mt-1 size-4 shrink-0" type="checkbox" name="publish" value="yes" />
          <span>
            公開・取り下げ・削除も許可する
            <span className="block text-sm text-muted-foreground">
              削除すると本文や編集履歴を元に戻せません。
            </span>
          </span>
        </label>
        <p className="text-sm text-muted-foreground">
          有効期間は90日間です。ブログ管理の「エージェントの接続」からいつでも取り消せます。
        </p>
        <div className="flex flex-wrap gap-3">
          <Button className="h-11" type="submit" name="decision" value="allow">
            接続を許可
          </Button>
          <Button className="h-11" variant="outline" type="submit" name="decision" value="deny">
            キャンセル
          </Button>
        </div>
      </form>
    </section>
  );
}
