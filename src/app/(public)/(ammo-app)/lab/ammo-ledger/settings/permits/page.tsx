import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { requireAmmoUser } from "@/features/ammo-ledger/auth/require-ammo-user";
import { AcquisitionPermitForm } from "@/features/ammo-ledger/components/acquisition-permit-form/acquisition-permit-form";
import { AcquisitionPermitList } from "@/features/ammo-ledger/components/acquisition-permit-list/acquisition-permit-list";
import { AmmoLedgerPanel } from "@/features/ammo-ledger/components/ammo-ledger-panel/ammo-ledger-panel";
import { UnlicensedAcquisitionQuotaForm } from "@/features/ammo-ledger/components/unlicensed-acquisition-quota-form/unlicensed-acquisition-quota-form";
import { listLedgerEntries } from "@/features/ammo-ledger/ledger/list-ledger-entries/list-ledger-entries";
import {
  resolveReturnToPath,
  returnToSearchParam,
} from "@/features/ammo-ledger/navigation/resolve-return-to-path/resolve-return-to-path";
import { listAcquisitionPermits } from "@/features/ammo-ledger/permit/list-acquisition-permits/list-acquisition-permits";
import { listPermitEvents } from "@/features/ammo-ledger/permit/list-permit-events/list-permit-events";
import { cn } from "@/lib/cn";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

export const metadata = { title: "譲受許可" };

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function AcquisitionPermitsSettingsPage({ searchParams }: PageProps) {
  const user = await requireAmmoUser();
  const [permits, permitEvents, ledgerEntries, params] = await Promise.all([
    listAcquisitionPermits({ userId: user.id }),
    listPermitEvents({ userId: user.id }),
    listLedgerEntries({ userId: user.id }),
    searchParams,
  ]);
  const returnTo = resolveReturnToPath({ value: params[returnToSearchParam] });
  const today = getTokyoIsoDate();

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">譲受許可</h1>
        <p className="text-sm text-muted-foreground">
          警察から交付された譲受許可と、狩猟者登録・捕獲許可で交付された無許可譲受票を登録します。帳簿の許可残数計算に使われます。
        </p>
        {returnTo ? (
          <p className="text-sm text-muted-foreground">許可を保存すると、記録の入力に戻ります。</p>
        ) : null}
      </div>

      <div className="no-print">
        <Link
          href="/lab/ammo-ledger/applications/acquisition-permit/new"
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          譲受許可申請書を作る
        </Link>
      </div>

      <AmmoLedgerPanel title="登録済み">
        <AcquisitionPermitList
          permits={permits}
          permitEvents={permitEvents}
          ledgerEntries={ledgerEntries}
          today={today}
        />
      </AmmoLedgerPanel>

      <AmmoLedgerPanel title="許可を追加">
        <AcquisitionPermitForm returnTo={returnTo} />
      </AmmoLedgerPanel>

      <div id="unlicensed">
        <AmmoLedgerPanel title="無許可譲受票を追加">
          <UnlicensedAcquisitionQuotaForm returnTo={returnTo} />
        </AmmoLedgerPanel>
      </div>
    </div>
  );
}
