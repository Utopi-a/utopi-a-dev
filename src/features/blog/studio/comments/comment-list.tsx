import { Button } from "@/components/ui/button";
import type { BlogComment } from "@/features/blog/model";
import type { LocatedComment } from "./locate-comments";

export function CommentList({
  comments,
  onSelect,
  onResolve,
}: {
  comments: LocatedComment[];
  onSelect: (options: { blockIndex: number }) => void;
  onResolve: (options: { comment: BlogComment }) => void;
}) {
  if (comments.length === 0) return null;
  return (
    <ul className="divide-y">
      {comments.map(({ comment, blockIndex, isMissing }) => (
        <li key={comment.id} className="pt-2.5 text-sm leading-relaxed first:pt-0">
          {isMissing ? (
            <>
              <p className="text-xs font-semibold text-destructive">元の段落が見つかりません</p>
              <blockquote className="my-1.5 line-clamp-4 border-l-2 border-border pl-2 text-muted-foreground [overflow-wrap:anywhere]">
                {comment.quote}
              </blockquote>
            </>
          ) : null}
          {!isMissing && blockIndex === null ? (
            <p className="text-xs font-semibold text-muted-foreground">記事全体</p>
          ) : null}
          {blockIndex === null ? (
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{comment.body}</p>
          ) : (
            <button
              type="button"
              className="min-h-11 w-full rounded-sm text-left pointer-fine:min-h-0 whitespace-pre-wrap [overflow-wrap:anywhere] hover:text-primary"
              onClick={() => onSelect({ blockIndex })}
            >
              {comment.body}
            </button>
          )}
          <Button
            variant="link"
            className="-ml-2 h-11 px-2 text-muted-foreground pointer-fine:h-9"
            onClick={() => onResolve({ comment })}
          >
            解決済みにする
          </Button>
        </li>
      ))}
    </ul>
  );
}
