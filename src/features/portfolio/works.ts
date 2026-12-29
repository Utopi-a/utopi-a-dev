export type WorkItem = {
  id: string;
  title: string;
  description: string;
  href: string;
};

export const workItems: WorkItem[] = [
  {
    id: "credit-checker-biol",
    title: "生物学類21生向け卒業要件チェッカー",
    description:
      "筑波大学生物学類の2021年度入学生向け。TWINSの成績表（CSV）から、取得済みの単位数と卒業に必要な科目を確認できます。",
    href: "https://credit-checker-biol.vercel.app/",
  },
  {
    id: "ammo-ledger",
    title: "実包管理帳簿",
    description: "猟銃実包の消費・譲受記録と法定帳簿出力。",
    href: "/lab/ammo-ledger",
  },
];
