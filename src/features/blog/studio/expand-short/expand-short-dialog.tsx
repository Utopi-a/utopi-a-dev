"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { expandShortAction } from "@/features/blog/actions";
import { callAction } from "../call-action";
import { StudioDialog } from "../studio-dialog";

const DEFAULT_REQUEST =
  "この短文を記事に広げてください。まず切り口を 2 つ提案し、足りない体験や写真を僕に聞いてください。事実や使用感は作らないでください。";

export function ExpandShortDialog({ postId, onClose }: { postId: string; onClose: () => void }) {
  const router = useRouter();
  // 送信に失敗しても、同じ id の再送なら下書きは 1 件にまとまる
  const articleIdRef = useRef<string | null>(null);
  const [request, setRequest] = useState(DEFAULT_REQUEST);
  const [error, setError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const create = async () => {
    articleIdRef.current ??= crypto.randomUUID();
    const id = articleIdRef.current;
    setIsCreating(true);
    setError(null);
    const result = await callAction({ run: () => expandShortAction({ postId, id, request }) });
    if (result.ok) {
      router.push(`/lab/blog/manage/${id}?request=1`);
      return;
    }
    setIsCreating(false);
    setError(result.error);
  };

  return (
    <StudioDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="記事に広げる"
      footer={
        <Button size="lg" disabled={!request.trim() || isCreating} onClick={() => void create()}>
          記事の下書きを作る
        </Button>
      }
    >
      <Label htmlFor="expand-short-request" className="mb-1">
        エージェントへの依頼
      </Label>
      <Textarea
        id="expand-short-request"
        value={request}
        maxLength={5000}
        className="min-h-32 md:text-base"
        onChange={(event) => setRequest(event.target.value)}
      />
      {error ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </StudioDialog>
  );
}
