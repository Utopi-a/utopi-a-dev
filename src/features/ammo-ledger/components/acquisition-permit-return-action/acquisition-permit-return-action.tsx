"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { IsoDateInput } from "@/components/ui/iso-date-input";
import { Label } from "@/components/ui/label";
import { showAmmoLedgerToast } from "@/features/ammo-ledger/feedback/show-ammo-ledger-toast/show-ammo-ledger-toast";
import { updateAcquisitionPermitReturnAction } from "@/features/ammo-ledger/permit/update-acquisition-permit-return/update-acquisition-permit-return-action";
import { useRequestAmmoLedgerWorkspaceRevalidation } from "@/features/ammo-ledger/workspace/use-ammo-ledger-workspace/use-ammo-ledger-workspace";

type AcquisitionPermitReturnActionProps = {
  permitId: string;
  /** 返納する書面の呼び名（許可証・無許可譲受票） */
  documentName: string;
  grantedOn: string;
  returnedOn: string | null;
  today: string;
};

export function AcquisitionPermitReturnAction({
  permitId,
  documentName,
  grantedOn,
  returnedOn,
  today,
}: AcquisitionPermitReturnActionProps) {
  const router = useRouter();
  const requestWorkspaceRevalidation = useRequestAmmoLedgerWorkspaceRevalidation();
  const [, startRefresh] = useTransition();
  const dateFieldId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [date, setDate] = useState(returnedOn ?? today);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleOpenChange(open: boolean) {
    if (open) {
      setDate(returnedOn ?? today);
      setError(null);
    }
    setIsOpen(open);
  }

  async function save({ nextReturnedOn }: { nextReturnedOn: string | null }) {
    setIsSaving(true);
    setError(null);
    try {
      const result = await updateAcquisitionPermitReturnAction({
        id: permitId,
        returnedOn: nextReturnedOn,
      });
      if (!result.ok) {
        setError(result.error ?? "保存に失敗しました");
        return;
      }
      setIsOpen(false);
      if (nextReturnedOn) {
        showAmmoLedgerToast({ action: "saved", subject: "返納日" });
      } else {
        toast.success("返納の記録を取り消しました");
      }
      requestWorkspaceRevalidation();
      startRefresh(() => router.refresh());
    } catch {
      setError("保存結果を確認できませんでした。時間をおいて再度お試しください。");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-9"
        onClick={() => handleOpenChange(true)}
      >
        {returnedOn ? "返納日を編集" : "返納を記録"}
      </Button>
      <Dialog open={isOpen} onOpenChange={handleOpenChange}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{documentName}の返納日</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void save({ nextReturnedOn: date });
            }}
          >
            <div className="space-y-2">
              <Label htmlFor={dateFieldId}>返納日</Label>
              <IsoDateInput
                id={dateFieldId}
                required
                min={grantedOn}
                max={today}
                value={date}
                onChange={({ value }) => setDate(value)}
              />
            </div>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <DialogFooter>
              {returnedOn ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-destructive hover:text-destructive sm:mr-auto"
                  disabled={isSaving}
                  onClick={() => void save({ nextReturnedOn: null })}
                >
                  返納を取り消す
                </Button>
              ) : null}
              <Button type="button" variant="ghost" onClick={() => handleOpenChange(false)}>
                やめる
              </Button>
              <Button type="submit" disabled={isSaving || !date}>
                記録する
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
