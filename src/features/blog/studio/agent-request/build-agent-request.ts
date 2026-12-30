import type { BlogComment, BlogPostKind } from "@/features/blog/model";

function indent({ text, prefix }: { text: string; prefix: string }) {
  return text
    .trim()
    .split("\n")
    .map((line) => `${prefix}${line}`)
    .join("\n");
}

function describeComment({ comment }: { comment: BlogComment }) {
  const target =
    comment.blockIndex === null
      ? "対象: 記事全体"
      : `対象の段落:\n${indent({ text: comment.quote, prefix: "  > " })}`;
  return `- メモ ${comment.id}\n  ${target}\n  要望:\n${indent({ text: comment.body, prefix: "    " })}`;
}

/** エージェントへ貼り付ける依頼文。接続の秘密の値は端末の CLI だけが持つので、ここには書かない。 */
export function buildAgentRequest({
  postId,
  kind,
  title,
  comments,
}: {
  postId: string;
  kind: BlogPostKind;
  title: string;
  comments: BlogComment[];
}) {
  const name = title.trim()
    ? `「${title.trim()}」`
    : kind === "short"
      ? "（短文）"
      : "（題名なし）";
  const commentIds = comments.map((comment) => comment.id).join(",");
  const reviseCommand = [
    `pnpm blog revise ${postId} draft.md --note "変えた点の要約"`,
    commentIds ? `--comments ${commentIds}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const instructions =
    comments.length > 0
      ? `修正メモ:\n\n${comments.map((comment) => describeComment({ comment })).join("\n\n")}`
      : "修正メモはありません。話の飛躍と読みづらい箇所を直してください。";

  return `ブログの原稿${name}を改稿してください。

記事 id: ${postId}

utopi-a-dev のリポジトリで、次の順に進めてください。

1. 原稿を読む
   pnpm blog read ${postId} --out draft.md
2. draft.md を直す。front matter の id と revision は変えない
3. 改稿案として出す
   ${reviseCommand}

元の口調を保ち、確認できない事実や使用感は足さないでください。未確認の点は返答に分けて書いてください。公開は僕が確認してから行います。

${instructions}
`;
}
