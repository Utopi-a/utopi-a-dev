import Link from "next/link";
import type { SaveState } from "./use-draft";

const LABELS = {
  saved: "保存済み",
  pending: "未保存",
  saving: "保存中…",
  conflict: "別の場所で更新されています",
} as const;

export function DraftStatus({
  postId,
  saveState,
  isKeptOnDevice,
  onRetry,
}: {
  postId: string;
  saveState: SaveState;
  isKeptOnDevice: boolean;
  onRetry: () => void;
}) {
  const isFailed = saveState.type === "failed";
  const isLosable = !isKeptOnDevice && saveState.type !== "saved" && saveState.type !== "saving";
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <span
        role="status"
        className={
          isFailed || saveState.type === "conflict" ? "text-destructive" : "text-muted-foreground"
        }
      >
        {isFailed ? `保存できませんでした。${saveState.error}` : LABELS[saveState.type]}
        {isLosable ? " この端末にも残せません。" : null}
      </span>
      {isFailed && saveState.needsLogin ? (
        <Link
          href={`/login?next=${encodeURIComponent(`/lab/blog/manage/${postId}`)}`}
          className="inline-flex min-h-11 items-center rounded-sm font-medium text-primary underline underline-offset-4"
        >
          ログインする
        </Link>
      ) : null}
      {isFailed && !saveState.needsLogin ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex min-h-11 items-center rounded-sm font-medium text-primary underline underline-offset-4"
        >
          もう一度保存
        </button>
      ) : null}
    </div>
  );
}
