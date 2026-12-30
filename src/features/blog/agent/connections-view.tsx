"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AgentConnection } from "@/features/blog/agent/agent-tokens";
import { approveAgentAction, revokeAgentAction } from "@/features/blog/agent/connection-actions";
import {
  buildConfirmationCode,
  type ConnectionRequest,
} from "@/features/blog/agent/connection-request";

type Message = { kind: "done" | "error"; text: string };

const dateTimeFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  dateStyle: "medium",
  timeStyle: "short",
});
const dateFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  dateStyle: "medium",
});

const unreachable: Message = {
  kind: "error",
  text: "サーバーに届きませんでした。通信を確かめて、もう一度押してください。",
};

export function ConnectionsView({
  connections,
  request,
  now,
}: {
  connections: AgentConnection[];
  request: ConnectionRequest | null;
  now: string;
}) {
  const router = useRouter();
  const [canPublish, setCanPublish] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [revoking, setRevoking] = useState<AgentConnection | null>(null);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  function approve({ tokenHash, name }: ConnectionRequest) {
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await approveAgentAction({ tokenHash, name, canPublish });
        if (!result.ok) {
          setMessage({ kind: "error", text: result.error });
          return;
        }
        setMessage({ kind: "done", text: `「${result.value.name}」を許可しました` });
        router.replace("/lab/blog/connections");
      } catch {
        setMessage(unreachable);
      }
    });
  }

  function revoke({ id, name }: AgentConnection) {
    setIsConfirmOpen(false);
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await revokeAgentAction({ tokenId: id });
        if (!result.ok) {
          setMessage({ kind: "error", text: result.error });
          return;
        }
        setMessage({ kind: "done", text: `「${name}」を取り消しました` });
        router.refresh();
      } catch {
        setMessage(unreachable);
      }
    });
  }

  return (
    <div className="space-y-6">
      {request ? (
        <section className="space-y-5 border-t border-border pt-6">
          <h2 className="text-lg leading-relaxed font-semibold wrap-anywhere">
            「{request.name}」を許可しますか？
          </h2>
          <dl>
            <dt className="text-sm text-muted-foreground">確認コード（端末の表示と同じか）</dt>
            <dd className="mt-1 font-mono text-3xl tracking-wider">
              {buildConfirmationCode({ tokenHash: request.tokenHash })}
            </dd>
          </dl>
          <label className="flex min-h-11 w-fit items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={canPublish}
              onChange={(event) => setCanPublish(event.target.checked)}
            />
            公開・取り下げ・削除も許可する
          </label>
          <div className="flex gap-2">
            <Button
              type="button"
              className="h-11 px-4 sm:h-9"
              disabled={isPending}
              onClick={() => approve(request)}
            >
              許可する
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-11 px-4 sm:h-9"
              disabled={isPending}
              onClick={() => router.replace("/lab/blog/connections")}
            >
              許可しない
            </Button>
          </div>
        </section>
      ) : null}
      {message ? (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={message.kind === "error" ? "text-sm text-destructive" : "text-sm"}
        >
          {message.text}
        </p>
      ) : null}
      {connections.length === 0 ? (
        <p className="text-sm text-muted-foreground">接続中のエージェントはありません。</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {connections.map((connection) => (
            <li key={connection.id} className="flex items-start justify-between gap-4 py-5">
              <div className="min-w-0 space-y-1">
                <p className="font-medium wrap-anywhere">{connection.name}</p>
                <p className="text-sm">
                  {connection.canPublish ? "公開・取り下げ・削除も可能" : "下書き・改稿案まで"}
                </p>
                <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
                  <span>
                    {connection.lastUsedAt
                      ? `最後に使った日時 ${dateTimeFormat.format(new Date(connection.lastUsedAt))}`
                      : "未使用"}
                  </span>
                  <span>
                    {connection.expiresAt <= now
                      ? "期限切れ"
                      : `期限 ${dateFormat.format(new Date(connection.expiresAt))}`}
                  </span>
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                className="-mt-2 h-11 text-muted-foreground hover:text-destructive sm:h-9"
                disabled={isPending}
                aria-label={`「${connection.name}」を取り消す`}
                onClick={() => {
                  setRevoking(connection);
                  setIsConfirmOpen(true);
                }}
              >
                取り消す
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={isConfirmOpen} onOpenChange={setIsConfirmOpen}>
        <DialogContent showCloseButton={false} aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle className="leading-snug wrap-anywhere">
              「{revoking?.name}」を取り消しますか？
            </DialogTitle>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              className="h-11 sm:h-9"
              onClick={() => setIsConfirmOpen(false)}
            >
              やめる
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="h-11 px-4 sm:h-9"
              onClick={() => {
                if (revoking) revoke(revoking);
              }}
            >
              取り消す
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
