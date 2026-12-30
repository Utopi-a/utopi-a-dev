"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { BlogResult } from "@/features/blog/model";
import { StudioDialog } from "./studio-dialog";

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onClose,
  onConfirm,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: () => Promise<BlogResult<unknown>>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  return (
    <StudioDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      footer={
        <>
          <Button variant="outline" size="lg" onClick={onClose}>
            戻る
          </Button>
          <Button
            variant="destructive"
            size="lg"
            disabled={isRunning}
            onClick={async () => {
              setIsRunning(true);
              const result = await onConfirm();
              setIsRunning(false);
              if (!result.ok) setError(result.error);
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p>{message}</p>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </StudioDialog>
  );
}
