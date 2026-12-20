/**
 * 無許可譲受票の返納期限。期間満了後30日以内に交付者（猟友会支部など）へ返納する
 * （警察庁「火薬類取締法に係る運用要領」譲渡・譲受 20）。
 * 譲受許可証は「速やかに」返納とされ（火薬類取締法施行令2条）、決まった期限がないため扱わない。
 * 端末のタイムゾーンで日付がずれないよう、UTC の暦だけで計算する。
 */
export function computeUnlicensedQuotaReturnDeadline({ expiresOn }: { expiresOn: string }): string {
  const [year, month, day] = expiresOn.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 30)).toISOString().slice(0, 10);
}
