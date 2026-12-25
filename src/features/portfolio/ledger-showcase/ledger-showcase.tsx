import Image from "next/image";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import type { WorkItem } from "@/features/portfolio/works";
import { cn } from "@/lib/cn";
import "./ledger-showcase.css";

const facts = [
  { term: "分冊", detail: "射撃用・狩猟用・有害鳥獣駆除用の 3 冊に分けて記録・印刷" },
  { term: "申請書", detail: "猟銃用火薬類等譲受許可申請書を別記様式第2号に重ねて印刷" },
  { term: "一覧", detail: "300 件以上の銃砲店と約 200 か所の射撃場から選んで登録" },
  { term: "端末", detail: "スマートフォンのホーム画面に追加して使える PWA" },
] as const;

type SampleEntry = {
  date: string;
  category: "繰越" | "譲受" | "消費";
  ammoType: "12番・散弾" | "12番・単弾";
  quantity: number;
  gun?: string;
  remarks?: string;
};

const sampleEntries: SampleEntry[] = [
  { date: "2026/01/01", category: "繰越", ammoType: "12番・散弾", quantity: 150 },
  {
    date: "2026/01/18",
    category: "消費",
    ammoType: "12番・散弾",
    quantity: 100,
    gun: "上下二連",
    remarks: "クレー射撃場",
  },
  {
    date: "2026/02/07",
    category: "譲受",
    ammoType: "12番・散弾",
    quantity: 250,
    remarks: "銃砲店",
  },
  {
    date: "2026/02/07",
    category: "譲受",
    ammoType: "12番・単弾",
    quantity: 50,
    remarks: "銃砲店",
  },
  {
    date: "2026/02/22",
    category: "消費",
    ammoType: "12番・散弾",
    quantity: 75,
    gun: "上下二連",
    remarks: "クレー射撃場",
  },
  {
    date: "2026/02/22",
    category: "消費",
    ammoType: "12番・単弾",
    quantity: 20,
    gun: "自動銃",
    remarks: "標的射撃場",
  },
];

function buildSampleRows() {
  const balanceByType = { "12番・散弾": 0, "12番・単弾": 0 };
  return sampleEntries.map((entry, index) => {
    const isPay = entry.category === "消費";
    balanceByType[entry.ammoType] += isPay ? -entry.quantity : entry.quantity;
    return {
      ...entry,
      no: index + 1,
      received: isPay ? null : entry.quantity,
      paid: isPay ? entry.quantity : null,
      typeBalance: balanceByType[entry.ammoType],
      totalBalance: balanceByType["12番・散弾"] + balanceByType["12番・単弾"],
    };
  });
}

/** 実包管理帳簿の紹介。印刷される帳簿と同じ列の並びに、記入例を入れて見せる */
export function LedgerShowcase({
  work,
  headingLevel: Heading,
}: {
  work: WorkItem;
  headingLevel: "h2" | "h3";
}) {
  return (
    <article className="ledger">
      <div className="ledger-inner site-container">
        <header className="ledger-head">
          <Image
            src="/icons/ammo-ledger-icon-192.png"
            alt=""
            width={72}
            height={72}
            className="ledger-icon"
          />
          <Heading className="pf-work-title">{work.title}</Heading>
          <p className="ledger-description">{work.description}</p>
          <Link
            href={work.href}
            prefetch={false}
            className={cn(buttonVariants({ variant: "outline", size: "lg" }), "self-start")}
          >
            ログインして帳簿を開く
          </Link>
        </header>

        <dl className="ledger-facts">
          {facts.map(({ term, detail }) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{detail}</dd>
            </div>
          ))}
        </dl>

        <figure className="ledger-sheet">
          <table>
            <caption>実包管理帳簿（射撃用）　2026年　記入例</caption>
            <thead>
              <tr>
                <th scope="col" className="ledger-wide">
                  No.
                </th>
                <th scope="col">年月日</th>
                <th scope="col">区分</th>
                <th scope="col">実包種類</th>
                <th scope="col">受</th>
                <th scope="col">払</th>
                <th scope="col" className="ledger-wide">
                  種類別残
                </th>
                <th scope="col">総残数</th>
                <th scope="col" className="ledger-wide">
                  使用銃
                </th>
                <th scope="col" className="ledger-wide">
                  摘要
                </th>
              </tr>
            </thead>
            <tbody>
              {buildSampleRows().map((row) => (
                <tr key={row.no}>
                  <td className="ledger-wide ledger-number">{row.no}</td>
                  <td>{row.date}</td>
                  <td>{row.category}</td>
                  <td>{row.ammoType}</td>
                  <td className="ledger-number">{row.received}</td>
                  <td className="ledger-number">{row.paid}</td>
                  <td className="ledger-wide ledger-number">{row.typeBalance}</td>
                  <td className="ledger-number">{row.totalBalance}</td>
                  <td className="ledger-wide">{row.gun}</td>
                  <td className="ledger-wide">{row.remarks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </figure>
      </div>
    </article>
  );
}
