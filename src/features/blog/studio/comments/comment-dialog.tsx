"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { BlogComment, BlogResult } from "@/features/blog/model";
import { StudioDialog } from "../studio-dialog";

/** 書きかけを失わないよう、保存できたときだけ閉じる。 */
export function CommentDialog({
  quote,
  existing,
  onClose,
  onAdd,
  onResolve,
}: {
  quote: string;
  existing: BlogComment[];
  onClose: () => void;
  onAdd: (options: { body: string }) => Promise<BlogResult<unknown>>;
  onResolve: (options: { comment: BlogComment }) => void;
}) {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async () => {
    if (!body.trim() || isSaving) return;
    setIsSaving(true);
    const result = await onAdd({ body });
    setIsSaving(false);
    if (result.ok) onClose();
    else setError(result.error);
  };

  return (
    <StudioDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="段落にメモ"
      footer={
        <Button size="lg" disabled={!body.trim() || isSaving} onClick={() => void submit()}>
          メモを保存
        </Button>
      }
    >
      <blockquote className="max-h-[18dvh] overflow-y-auto border-l pl-3 text-sm whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
        {quote}
      </blockquote>
      {existing.length > 0 ? (
        <ul className="mt-4 divide-y border-y">
          {existing.map((comment) => (
            <li key={comment.id} className="flex items-start justify-between gap-3 py-2 text-sm">
              <span className="py-2.5 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {comment.body}
              </span>
              <Button
                variant="ghost"
                className="h-11 text-muted-foreground"
                onClick={() => onResolve({ comment })}
              >
                解決済みにする
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <Label htmlFor="blog-comment-body" className="sr-only">
        メモ
      </Label>
      <Textarea
        id="blog-comment-body"
        autoFocus
        value={body}
        maxLength={5000}
        placeholder="測定したときの条件も添えて"
        className="mt-4 min-h-28 md:text-base"
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.key !== "Enter") return;
          if (event.metaKey || event.ctrlKey) void submit();
        }}
      />
      {error ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </StudioDialog>
  );
}
