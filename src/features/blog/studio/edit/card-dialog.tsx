"use client";

import { ImagePlusIcon, XIcon } from "lucide-react";
import { type ClipboardEvent, type FormEvent, useId, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StudioDialog } from "../studio-dialog";
import {
  buildCardMarkdown,
  type CardInput,
  MAX_CARD_TITLE_LENGTH,
  MAX_CARD_URL_LENGTH,
  splitPastedCard,
} from "./build-card-markdown";
import { uploadImage } from "./upload-image";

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
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [failure, setFailure] = useState<{ field: "url" | "title"; error: string } | null>(null);
  const filledTitleRef = useRef(initial.url ? initial.title : "");
  const markdownRef = useRef<string | null>(null);
  const errorId = `${id}-error`;

  const change = (patch: Partial<CardInput>) => {
    setInput((current) => ({ ...current, ...patch }));
    setFailure(null);
  };

  const pasteUrl = (event: ClipboardEvent) => {
    const pasted = splitPastedCard({
      text: event.clipboardData.getData("text/plain"),
      title: input.title,
      filledTitle: filledTitleRef.current,
    });
    if (!pasted) return;
    event.preventDefault();
    if (pasted.title !== input.title) filledTitleRef.current = pasted.title;
    change(pasted);
  };

  const addPhoto = async (file: File) => {
    setUploading(true);
    setPhotoError("");
    const result = await uploadImage({ file });
    setUploading(false);
    if (result.ok) change({ photoUrl: result.asset.url });
    else setPhotoError(result.error);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (uploading) return;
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
        <Button disabled={uploading} type="submit" form={`${id}-form`} size="lg">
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
            onPaste={pasteUrl}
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
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <div className="flex items-center gap-1">
            <label
              className={buttonVariants({
                variant: "outline",
                className: "relative min-h-11 focus-within:ring-2",
              })}
            >
              <input
                type="file"
                className="absolute inset-0 w-full cursor-pointer opacity-0"
                accept="image/*"
                disabled={uploading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void addPhoto(file);
                }}
              />
              {input.photoUrl ? (
                // biome-ignore lint/performance/noImgElement: 投稿前の画像を共有キャッシュに保存しない
                <img src={input.photoUrl} alt="" className="size-8 rounded object-cover" />
              ) : (
                <ImagePlusIcon aria-hidden />
              )}
              {uploading ? "送信中…" : input.photoUrl ? "写真を変更" : "写真を添える"}
            </label>
            {input.photoUrl ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11"
                disabled={uploading}
                aria-label="写真を外す"
                onClick={() => {
                  change({ photoUrl: undefined });
                  setPhotoError("");
                }}
              >
                <XIcon aria-hidden />
              </Button>
            ) : null}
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
        </div>
        {photoError ? (
          <p role="alert" className="text-sm text-destructive">
            {photoError}
          </p>
        ) : null}
        {failure ? (
          <p id={errorId} role="alert" className="text-sm text-destructive">
            {failure.error}
          </p>
        ) : null}
      </form>
    </StudioDialog>
  );
}
