export type LabEntry = {
  id: string;
  title: string;
  description: string;
  status: "active" | "planned";
  href?: string;
};

export const labEntries: LabEntry[] = [
  {
    id: "utopia-live2d",
    title: "ゆーとぴあちゃん",
    description: "Live2Dの看板キャラクターとおしゃべり。",
    status: "active",
    href: "/lab/utopia",
  },
  {
    id: "auth-studio",
    title: "Studio",
    description: "ダッシュボードとアカウント設定。ログインが必要です。",
    status: "active",
  },
  {
    id: "ammo-ledger",
    title: "実包管理帳簿",
    description: "猟銃実包の消費・譲受記録と法定帳簿出力。",
    status: "active",
    href: "/lab/ammo-ledger",
  },
  {
    id: "local-llm",
    title: "ローカル LLM チャット",
    description: "ブラウザ上で動作。ログイン不要。",
    status: "active",
    href: "/lab/local-llm",
  },
  {
    id: "blog-engine",
    title: "ブログ基盤",
    description: "記事の下書きと公開。",
    status: "planned",
  },
  {
    id: "billing",
    title: "課金まわり",
    description: "ログイン後のページとStripeの連携。",
    status: "planned",
  },
];
