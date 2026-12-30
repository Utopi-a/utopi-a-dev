"use client";

import { CopyIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StudioDialog } from "../studio-dialog";

export function AgentRequestDialog({ request, onClose }: { request: string; onClose: () => void }) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(request);
  const [hasFailed, setHasFailed] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      textareaRef.current?.select();
      setHasFailed(true);
      return;
    }
    toast.success("依頼文をコピーしました");
    onClose();
  };

  return (
    <StudioDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="AI への依頼文"
      className="sm:max-w-2xl"
      footer={
        <Button size="lg" onClick={() => void copy()}>
          <CopyIcon aria-hidden />
          コピー
        </Button>
      }
    >
      <Textarea
        ref={textareaRef}
        aria-label="依頼文"
        value={text}
        className="field-sizing-fixed h-[50dvh] text-sm leading-relaxed"
        onChange={(event) => setText(event.target.value)}
      />
      {hasFailed ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          自動でコピーできませんでした。選択中の文をコピーしてください。
        </p>
      ) : null}
    </StudioDialog>
  );
}
