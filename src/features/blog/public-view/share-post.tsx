"use client";

import { LinkIcon, Share2Icon, SquareCodeIcon } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Outcome = { message: string; manualCopyText?: string };

const subscribeToNothing = () => () => {};

function focusOnMount(input: HTMLInputElement | null) {
  input?.focus();
}

/** 共有シートを閉じたときと、開いている間にもう一度押したときは、失敗として扱わない。 */
function isShareDismissed({ error }: { error: unknown }) {
  return (
    error instanceof DOMException &&
    (error.name === "AbortError" || error.name === "InvalidStateError")
  );
}

type SharePostProps = { title: string; url: string; markdownLink: string };

export function SharePost({ title, url, markdownLink }: SharePostProps) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const canShare = useSyncExternalStore(
    subscribeToNothing,
    () => typeof navigator.share === "function",
    () => false,
  );

  async function copy({ text, copiedMessage }: { text: string; copiedMessage: string }) {
    setOutcome(null);
    try {
      await navigator.clipboard.writeText(text);
      setOutcome({ message: copiedMessage });
    } catch {
      setOutcome({
        message: "自動でコピーできませんでした。選択中の文字をコピーしてください。",
        manualCopyText: text,
      });
    }
  }

  async function share() {
    setOutcome(null);
    try {
      await navigator.share({ title, url });
    } catch (error) {
      if (isShareDismissed({ error })) return;
      setOutcome({
        message: "共有できませんでした。選択中のリンクをコピーしてください。",
        manualCopyText: url,
      });
    }
  }

  return (
    <footer className="blog-share">
      <div className="blog-share-actions">
        <Button
          variant="ghost"
          className="h-11 px-1.5"
          onClick={() => void copy({ text: url, copiedMessage: "リンクをコピーしました" })}
        >
          <LinkIcon aria-hidden />
          リンクをコピー
        </Button>
        <Button
          variant="ghost"
          className="h-11 px-1.5"
          onClick={() =>
            void copy({ text: markdownLink, copiedMessage: "Markdown のリンクをコピーしました" })
          }
        >
          <SquareCodeIcon aria-hidden />
          Markdown でコピー
        </Button>
        {canShare ? (
          <Button variant="ghost" className="h-11 px-1.5" onClick={() => void share()}>
            <Share2Icon aria-hidden />
            共有
          </Button>
        ) : null}
      </div>
      <p role="status" className="blog-share-status">
        {outcome?.message}
      </p>
      {outcome?.manualCopyText ? (
        <Input
          ref={focusOnMount}
          readOnly
          aria-label="コピーする文字"
          className="mt-2 h-11 selection:bg-primary/20 selection:text-foreground"
          value={outcome.manualCopyText}
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : null}
    </footer>
  );
}
