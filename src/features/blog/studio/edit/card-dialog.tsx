"use client";

import { type FormEvent, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StudioDialog } from "../studio-dialog";
import {
  buildCardMarkdown,
  type CardInput,
  MAX_CARD_TITLE_LENGTH,
  MAX_CARD_URL_LENGTH,
} from "./build-card-markdown";

export function CardDialog({
  initial,
  onClose,
  onInsert,
}: {
  initial: CardInput;
  onClose: () => void;
  onInsert: (options: { markdown: string }) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(true);
  const [input, setInput] = useState(initial);
  const [failure, setFailure] = useState<{ field: "url" | "title"; error: string } | null>(null);
  const markdownRef = useRef<string | null>(null);
  const errorId = `${id}-error`;

  const change = (patch: Partial<CardInput>) => {
    setInput((current) => ({ ...current, ...patch }));
    setFailure(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = buildCardMarkdown(input);
    if (!result.ok) {
      setFailure(result);
      document.getElementById(`${id}-${result.field}`)?.focus();
      return;
    }
    markdownRef.current = result.markdown;
    setOpen(false);
  };

  const describeField = (field: "url" | "title") => ({
    id: `${id}-${field}`,
    "aria-invalid": failure?.field === field,
    "aria-describedby": failure?.field === field ? errorId : undefined,
  });

  return (
    <StudioDialog
      open={open}
      onOpenChange={setOpen}
      title="カードを入れる"
      onCloseAutoFocus={(event) => {
        // 閉じる処理がフォーカスを戻した後でないと、カーソル位置へ入れられない
        const markdown = markdownRef.current;
        if (markdown) {
          event.preventDefault();
          onInsert({ markdown });
        }
        onClose();
      }}
      footer={
        <Button type="submit" form={`${id}-form`} size="lg">
          入れる
        </Button>
      }
    >
      <form id={`${id}-form`} noValidate onSubmit={submit} className="space-y-4">
        <div className="space-y-1">
          <Label htmlFor={`${id}-url`}>URL</Label>
          <Input
            {...describeField("url")}
            type="url"
            value={input.url}
            required
            maxLength={MAX_CARD_URL_LENGTH}
            placeholder="https://"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            className="h-11 md:text-base"
            onChange={(event) => change({ url: event.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-title`}>題名（任意）</Label>
          <Input
            {...describeField("title")}
            value={input.title}
            maxLength={MAX_CARD_TITLE_LENGTH}
            autoComplete="off"
            className="h-11 md:text-base"
            onChange={(event) => change({ title: event.target.value })}
          />
        </div>
        <label className="flex min-h-11 w-fit items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={input.isAd}
            className="size-4 accent-primary"
            onChange={(event) => change({ isAd: event.target.checked })}
          />
          広告リンク
        </label>
        {failure ? (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {failure.error}
          </p>
        ) : null}
      </form>
    </StudioDialog>
  );
}
