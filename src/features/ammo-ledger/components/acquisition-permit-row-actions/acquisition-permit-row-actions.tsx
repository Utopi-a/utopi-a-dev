"use client";

import { AcquisitionPermitReturnAction } from "@/features/ammo-ledger/components/acquisition-permit-return-action/acquisition-permit-return-action";
import { MasterRowActions } from "@/features/ammo-ledger/components/master-row-actions/master-row-actions";
import { deleteAcquisitionPermitAction } from "@/features/ammo-ledger/permit/delete-acquisition-permit/delete-acquisition-permit-action";

type AcquisitionPermitRowActionsProps = {
  permitId: string;
  /** 返納を記録できる許可だけに渡す */
  permitReturn?: {
    documentName: string;
    grantedOn: string;
    returnedOn: string | null;
    today: string;
  };
};

export function AcquisitionPermitRowActions({
  permitId,
  permitReturn,
}: AcquisitionPermitRowActionsProps) {
  return (
    <div className="flex items-start gap-2">
      {permitReturn ? (
        <AcquisitionPermitReturnAction permitId={permitId} {...permitReturn} />
      ) : null}
      <MasterRowActions
        recordId={permitId}
        deletedSubject="譲受許可"
        deleteNote="この許可の取得・繰越の記録も削除され、帳簿の許可残数が変わります。"
        deleteAction={deleteAcquisitionPermitAction}
      />
    </div>
  );
}
