export type LabEntry = {
  id: string;
  title: string;
  description: string;
  status: "active" | "planned";
  href?: string;
};

export const utopiaLabEntry = {
  id: "utopia-live2d",
  title: "ゆーとぴあちゃん",
  description:
    "Live2D モデルにした看板キャラクター。視線・まばたき・髪の揺れ・表情、マイクでの口パク。",
  status: "active",
  href: "/lab/utopia",
} satisfies LabEntry;

export const localLlmLabEntry = {
  id: "local-llm",
  title: "ローカル LLM チャット",
  description: "WebGPU + Transformers.js で複数モデルをブラウザ内推論。ログイン不要。",
  status: "active",
  href: "/lab/local-llm",
} satisfies LabEntry;

export const labEntries: LabEntry[] = [
  utopiaLabEntry,
  {
    id: "auth-studio",
    title: "認証 Studio",
    description: "Better Auth（メール / SSO）とログイン後エリア。Lab 上部の Studio から入る。",
    status: "active",
  },
  {
    id: "ammo-ledger",
    title: "実包管理帳簿",
    description: "猟銃実包の消費・譲受記録と法定帳簿出力。",
    status: "active",
    href: "/lab/ammo-ledger",
  },
  localLlmLabEntry,
  {
    id: "blog-engine",
    title: "ブログ基盤",
    description: "記事の下書き・公開は /lab/blog/manage で整備予定。",
    status: "planned",
  },
  {
    id: "billing",
    title: "課金まわり",
    description: "Stripe 連携など、認証済みエリア向けの機能検証。",
    status: "planned",
  },
];
