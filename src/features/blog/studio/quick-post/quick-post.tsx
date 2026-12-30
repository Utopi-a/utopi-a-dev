"use client";

import { ImagePlusIcon, PenLineIcon, SendIcon } from "lucide-react";
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { quickPublishAction, undoPublishAction } from "@/features/blog/actions";
import { cn } from "@/lib/cn";
import { callAction } from "../call-action";
import { createDeviceCopyKey } from "../device-copies";
import { imageFiles } from "../edit/image-files";
import { markdownKeyDown } from "../edit/markdown-input";
import { MarkdownTools } from "../edit/markdown-tools";
import { StudioDialog } from "../studio-dialog";
import { composeShortBody } from "./compose-short-body";
import {
  newQuickDraft,
  openQuickDraft,
  type QuickDraft,
  quickDraftPrefix,
  removeUnownedQuickDraft,
  shortBodySchema,
  writeQuickDraft,
} from "./quick-draft";
import { QuickPhotoList } from "./quick-photo-list";
import { toUploadedPhotos, useQuickPhotos } from "./use-quick-photos";

const TOO_LONG = `写真の分を含めて ${shortBodySchema.maxLength?.toLocaleString("ja-JP")} 文字までです。短くしてください。`;

type PublishedShort = Pick<QuickDraft, "id" | "text" | "photos"> & { revision: number };

export function QuickPost({
  userId,
  isInitiallyOpen = false,
}: {
  userId: string;
  isInitiallyOpen?: boolean;
}) {
  const [copyKey] = useState(() => createDeviceCopyKey({ prefix: quickDraftPrefix({ userId }) }));
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState<QuickDraft | null>(null);
  const [isKeptOnDevice, setIsKeptOnDevice] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const isSendingRef = useRef(false);
  const draftRef = useRef<QuickDraft | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const store = useCallback(
    (next: QuickDraft) => {
      draftRef.current = next;
      setDraft(next);
      setIsKeptOnDevice(writeQuickDraft({ key: copyKey, draft: next }));
    },
    [copyKey],
  );

  const { items, itemsRef, add, retry, remove, reset, setAlt } = useQuickPhotos({
    onChange: (next) => {
      const current = draftRef.current ?? newQuickDraft();
      store({ ...current, photos: toUploadedPhotos({ items: next }) });
    },
  });

  const load = useCallback(
    (next: QuickDraft) => {
      draftRef.current = next;
      setDraft(next);
      reset({ photos: next.photos });
      setError(null);
      setIsOpen(true);
    },
    [reset],
  );

  const open = () => {
    // 閉じている間も送っている写真は、端末の書きかけにはまだ無い
    if (itemsRef.current.some(({ upload }) => upload.type !== "uploaded")) setIsOpen(true);
    else load(openQuickDraft({ userId, key: copyKey }));
  };

  // 書きかけは端末にあるので、サーバーの描画では開けない
  useEffect(() => {
    removeUnownedQuickDraft();
    if (isInitiallyOpen) load(openQuickDraft({ userId, key: copyKey }));
  }, [isInitiallyOpen, load, userId, copyKey]);

  const undo = async (published: PublishedShort) => {
    const { id, text, photos, revision } = published;
    const result = await callAction({
      run: () => undoPublishAction({ postId: id, publishedRevision: revision }),
    });
    if (!result.ok) {
      const canRetry = result.code !== "conflict";
      toast.error(`取り消せませんでした。${result.error}`, {
        action: canRetry && { label: "もう一度", onClick: () => void undo(published) },
      });
      return;
    }
    // 取り下げた短文と混ざらないよう、戻した内容は新しい id で投稿する
    const current = draftRef.current ?? newQuickDraft();
    const restored = newQuickDraft({
      text: [text, current.text.trim()].filter(Boolean).join("\n\n"),
      photos: [...photos, ...current.photos],
    });
    store(restored);
    load(restored);
    toast("投稿を取り消しました");
  };

  const isUploading = items.some(({ upload }) => upload.type === "uploading");
  const hasFailedPhoto = items.some(({ upload }) => upload.type === "failed");
  const isEmpty = !draft?.text.trim() && items.length === 0;
  const canSend = !isEmpty && !isUploading && !hasFailedPhoto && !isSending;

  const send = async () => {
    if (!draft || !canSend || isSendingRef.current) return;
    const { id, text, photos, unconfirmedBodies } = draft;
    const body = composeShortBody({ text, photos });
    if (!shortBodySchema.safeParse(body).success) {
      setError(TOO_LONG);
      return;
    }
    isSendingRef.current = true;
    setIsSending(true);
    setError(null);
    // 応答の前に画面を閉じても、次に開いたときに送信済みと分かるよう先に残す
    store({ ...draft, unconfirmedBodies: [...new Set([...unconfirmedBodies, body])] });
    const result = await callAction({
      run: () => quickPublishAction({ id, body, unconfirmedBodies }),
    });
    isSendingRef.current = false;
    setIsSending(false);
    if (!result.ok) {
      if (result.code === "conflict") {
        store(newQuickDraft({ text, photos, isSeparatePost: true }));
        return;
      }
      // unavailable 以外は、サーバーが公開せずに断ったと分かっている
      if (result.code !== "unavailable") store(draft);
      setError(result.error);
      return;
    }
    store(newQuickDraft());
    reset({ photos: [] });
    setIsOpen(false);
    toast.success("短文を公開しました", {
      duration: 10_000,
      action: {
        label: "取り消す",
        onClick: () => void undo({ id, text, photos, revision: result.value.revision }),
      },
    });
  };

  const addPhotos = ({ files }: { files: File[] }) => {
    if (files.length > 0 && !isSendingRef.current) add({ files });
  };

  const sendWithShortcut = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.key !== "Enter") return;
    if (!event.metaKey && !event.ctrlKey) return;
    event.preventDefault();
    void send();
  };

  const status = !isKeptOnDevice
    ? "この端末に保存できません"
    : isUploading
      ? "写真を送っています…"
      : hasFailedPhoto
        ? "送れなかった写真があります"
        : isEmpty
          ? null
          : "この端末に保存済み";

  return (
    <>
      <Button className="h-11 px-4" onClick={open}>
        <PenLineIcon aria-hidden />
        短文を書く
      </Button>
      <StudioDialog
        open={isOpen}
        onOpenChange={setIsOpen}
        title="短文を書く"
        // 中央に置くと、スマートフォンのキーボードに「公開する」が隠れる
        className="max-sm:top-[calc(1rem+env(safe-area-inset-top))] max-sm:max-h-[calc(100dvh-2rem-env(safe-area-inset-top))] max-sm:translate-y-0"
        footer={
          <>
            <p role="status" className="mr-auto text-sm text-muted-foreground">
              {status}
            </p>
            <Button className="h-11 px-4" disabled={!canSend} onClick={() => void send()}>
              <SendIcon aria-hidden />
              {isSending ? "公開しています…" : "公開する"}
            </Button>
          </>
        }
      >
        {/* biome-ignore lint/a11y/noStaticElementInteractions: 中の入力欄と写真の説明で同じ操作を受け取る */}
        <div
          className={cn("rounded-sm", isDragging && "ring-3 ring-primary/40")}
          onKeyDown={sendWithShortcut}
          onPaste={(event) => {
            const files = imageFiles({ files: event.clipboardData.files });
            // 表計算などは文字と一緒に画像も渡すので、文字があれば文字を貼る
            if (files.length === 0 || event.clipboardData.types.includes("text/plain")) return;
            event.preventDefault();
            addPhotos({ files });
          }}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            setIsDragging(false);
            if (!event.dataTransfer.types.includes("Files")) return;
            event.preventDefault();
            addPhotos({ files: imageFiles({ files: event.dataTransfer.files }) });
          }}
        >
          <Textarea
            aria-label="短文"
            ref={textareaRef}
            onKeyDown={markdownKeyDown}
            autoFocus
            value={draft?.text ?? ""}
            // 送信中に書き足すと、その分が公開されずに消える
            readOnly={isSending}
            placeholder="いま書き留めたいこと"
            className="max-h-[32dvh] min-h-36 rounded-none border-0 border-b px-0 text-base leading-loose shadow-none focus-visible:border-ring focus-visible:shadow-[inset_0_-1px_0_var(--ring)] focus-visible:ring-0 sm:max-h-[45dvh] md:text-base dark:bg-transparent"
            onChange={(event) =>
              store({ ...(draftRef.current ?? newQuickDraft()), text: event.target.value })
            }
          />
          <QuickPhotoList
            items={items}
            isLocked={isSending}
            onChangeAlt={setAlt}
            onRetry={retry}
            onRemove={remove}
          />
        </div>
        <div className="mt-2 -ml-2.5 flex flex-wrap items-center text-muted-foreground">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              addPhotos({ files: imageFiles({ files: event.target.files }) });
              event.target.value = "";
            }}
          />
          <Button
            variant="ghost"
            className="h-11 px-2.5"
            disabled={isSending}
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlusIcon aria-hidden />
            写真
          </Button>
          <MarkdownTools compact disabled={isSending} textareaRef={textareaRef} />
        </div>
        {draft?.isSeparatePost ? (
          <p role="alert" className="mt-2 text-sm">
            前に送った短文は投稿済みで、そのあと別の画面で変更されたか取り下げられています。いまの内容はまだ公開していません。「公開する」を押すと、別の短文として公開します。
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-2 text-sm text-destructive">
            公開できませんでした。{error}
          </p>
        ) : null}
      </StudioDialog>
    </>
  );
}
