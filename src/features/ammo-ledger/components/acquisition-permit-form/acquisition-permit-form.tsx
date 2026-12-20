"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IsoDateInput } from "@/components/ui/iso-date-input";
import { Label } from "@/components/ui/label";
import { FieldSelect } from "@/features/ammo-ledger/components/field-select";
import { PurposeSelect } from "@/features/ammo-ledger/components/purpose-select/purpose-select";
import { showAmmoLedgerToast } from "@/features/ammo-ledger/feedback/show-ammo-ledger-toast/show-ammo-ledger-toast";
import { buildLedgerHref } from "@/features/ammo-ledger/ledger/build-ledger-href/build-ledger-href";
import { useAmmoLedgerMutationNavigation } from "@/features/ammo-ledger/navigation/use-ammo-ledger-mutation-navigation/use-ammo-ledger-mutation-navigation";
import { createAcquisitionPermitAction } from "@/features/ammo-ledger/permit/create-acquisition-permit/create-acquisition-permit-action";
import {
  type AcquisitionPermitName,
  acquisitionPermitNameOptions,
  defaultAcquisitionPermitName,
} from "@/features/ammo-ledger/schema/acquisition-permit-name-options";
import {
  type AcquisitionPermitPurpose,
  acquisitionPermitPurposeOptions,
  defaultAcquisitionPermitPurpose,
} from "@/features/ammo-ledger/schema/acquisition-permit-purpose-options";
import { getLatestAcquisitionPermitExpiresOn } from "@/features/ammo-ledger/schema/acquisition-permit-schema";
import type { LedgerPurpose } from "@/features/ammo-ledger/schema/ledger-purpose";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

type AcquisitionPermitFormProps = {
  /** 記録画面から登録に来たとき、保存後に戻る検証済みのパス */
  returnTo?: string | null;
};

export function AcquisitionPermitForm({ returnTo }: AcquisitionPermitFormProps = {}) {
  const navigateAfterMutation = useAmmoLedgerMutationNavigation();
  const today = getTokyoIsoDate();

  const [ledgerPurpose, setLedgerPurpose] = useState<LedgerPurpose>("shooting");
  const [name, setName] = useState(defaultAcquisitionPermitName);
  const [permitPurpose, setPermitPurpose] = useState(defaultAcquisitionPermitPurpose);
  const [grantedOn, setGrantedOn] = useState(today);
  const [expiresOn, setExpiresOn] = useState(
    getLatestAcquisitionPermitExpiresOn({ grantedOn: today }),
  );
  const [quantity, setQuantity] = useState("5000");
  const [memo, setMemo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const latestExpiresOn = getLatestAcquisitionPermitExpiresOn({ grantedOn });

  function handleGrantedOnChange(value: string) {
    setGrantedOn(value);
    if (
      expiresOn < value ||
      expiresOn > getLatestAcquisitionPermitExpiresOn({ grantedOn: value })
    ) {
      setExpiresOn(getLatestAcquisitionPermitExpiresOn({ grantedOn: value }));
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setIsPending(true);
    setError(null);

    try {
      const result = await createAcquisitionPermitAction({
        ledgerPurpose,
        name,
        permitPurpose,
        grantedOn,
        expiresOn,
        quantity: Number(quantity) || 0,
        memo: memo || undefined,
      });

      if (!result.ok) {
        setError(result.error);

        return;
      }

      showAmmoLedgerToast({ action: "created", subject: "譲受許可" });
      navigateAfterMutation({ href: returnTo ?? buildLedgerHref({ purpose: ledgerPurpose }) });
    } catch {
      setError("通信に失敗しました。帳簿で保存状況を確認してから、再試行してください。");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit}>
      <PurposeSelect value={ledgerPurpose} onChange={setLedgerPurpose} />

      <FieldSelect
        id="permit-name"
        label="名称"
        value={name}
        onChange={(value) => setName(value as AcquisitionPermitName)}
        options={acquisitionPermitNameOptions.map((option) => ({
          value: option,
          label: option,
        }))}
        required
        placeholder=""
      />

      <FieldSelect
        id="permit-purpose"
        label="譲受の目的"
        value={permitPurpose}
        onChange={(value) => setPermitPurpose(value as AcquisitionPermitPurpose)}
        options={acquisitionPermitPurposeOptions.map((option) => ({
          value: option,
          label: option,
        }))}
        required
        placeholder=""
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="granted-on">付与日</Label>
          <IsoDateInput
            id="granted-on"
            required
            value={grantedOn}
            onChange={({ value }) => handleGrantedOnChange(value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="expires-on">有効期限</Label>
          <IsoDateInput
            id="expires-on"
            required
            value={expiresOn}
            min={grantedOn}
            max={latestExpiresOn}
            onChange={({ value }) => setExpiresOn(value)}
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="permit-quantity">許可数量（発）</Label>
        <Input
          id="permit-quantity"
          type="number"
          min={1}
          required
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          1回の譲受許可で交付される数量です。帳簿の許可残数は譲受に応じて減ります。
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="permit-memo">メモ</Label>
        <Input id="permit-memo" value={memo} onChange={(e) => setMemo(e.target.value)} />
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <Button type="submit" disabled={isPending}>
        {isPending ? "登録中…" : "許可を登録"}
      </Button>
    </form>
  );
}
