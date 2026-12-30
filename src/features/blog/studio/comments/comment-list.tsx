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
    <ul className="space-y-3">
      {comments.map(({ comment, blockIndex, isMissing }) => (
        <li key={comment.id} className="rounded-lg bg-accent px-3 py-2.5 text-sm leading-relaxed">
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
              className="w-full rounded text-left whitespace-pre-wrap [overflow-wrap:anywhere] hover:text-primary"
              onClick={() => onSelect({ blockIndex })}
            >
              {comment.body}
            </button>
          )}
          <Button
            variant="link"
            className="h-auto px-0 pt-1.5"
            onClick={() => onResolve({ comment })}
          >
            解決済みにする
          </Button>
        </li>
      ))}
    </ul>
  );
}
