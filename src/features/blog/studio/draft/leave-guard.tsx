"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { StudioDialog } from "../studio-dialog";

function findInternalDestination({ event }: { event: MouseEvent }): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = event.target instanceof Element ? event.target.closest("a") : null;
  if (!anchor?.href || anchor.target === "_blank" || anchor.hasAttribute("download")) return null;
  const url = new URL(anchor.href);
  if (url.origin !== location.origin) return null;
  if (url.pathname === location.pathname && url.search === location.search) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** 未保存のままページを離れるのを止める。別サイトへの移動とタブを閉じる操作は、ブラウザの確認に任せる。 */
export function LeaveGuard({
  isUnsaved,
  isKeptOnDevice,
  onSave,
}: {
  isUnsaved: boolean;
  isKeptOnDevice: boolean;
  /** 保存できたら true */
  onSave: () => Promise<boolean>;
}) {
  const router = useRouter();
  const [destination, setDestination] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    if (!isUnsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const intercept = (event: MouseEvent) => {
      const href = findInternalDestination({ event });
      if (!href) return;
      event.preventDefault();
      event.stopPropagation();
      setHasFailed(false);
      setDestination(href);
    };
    window.addEventListener("beforeunload", warn);
    // Next の Link より先に受け取る
    document.addEventListener("click", intercept, { capture: true });
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", intercept, { capture: true });
    };
  }, [isUnsaved]);

  const leave = () => {
    if (destination) router.push(destination);
    setDestination(null);
  };

  return (
    <StudioDialog
      open={destination !== null}
      onOpenChange={(open) => !open && setDestination(null)}
      title="保存していない変更があります"
      footer={
        <>
          {hasFailed ? (
            <Button variant="outline" size="lg" onClick={leave}>
              保存せずに移動
            </Button>
          ) : null}
          <Button
            size="lg"
            disabled={isSaving}
            onClick={async () => {
              setIsSaving(true);
              const isSaved = await onSave();
              setIsSaving(false);
              if (isSaved) leave();
              else setHasFailed(true);
            }}
          >
            保存して移動
          </Button>
        </>
      }
    >
      {hasFailed ? (
        <p role="alert" className="text-destructive">
          保存できませんでした。
          {isKeptOnDevice
            ? "書いた内容はこの端末に残っていて、次に開いたときに戻ります。"
            : "この端末にも残せていないため、移動すると書いた内容は消えます。"}
        </p>
      ) : (
        <p>移動する前に保存しますか。</p>
      )}
    </StudioDialog>
  );
}
