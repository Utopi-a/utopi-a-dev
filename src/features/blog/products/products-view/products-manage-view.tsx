import Link from "next/link";
import type { ReactNode } from "react";
import type { ProductsOverview } from "@/features/blog/products/products-overview";
import { ClickTable } from "@/features/blog/products/products-view/click-table";
import { ManagedProductRow } from "@/features/blog/products/products-view/managed-product-row";
import { OutcomeEditor } from "@/features/blog/products/products-view/outcome-editor";

const selectableMonths = 24;

function listOutcomeMonths({ today, entered }: { today: string; entered: string[] }) {
  const [year, month] = today.split("-").map(Number);
  const recent = Array.from({ length: selectableMonths }, (_, index) =>
    new Date(Date.UTC(year, month - 1 - index, 1)).toISOString().slice(0, 7),
  );
  return [...new Set([...recent, ...entered])].sort().reverse();
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function ProductsManageView({
  overview: { products, postClicks, outcomes, reviewCandidates },
  today,
}: {
  overview: ProductsOverview;
  /** 日本時間の YYYY-MM-DD */
  today: string;
}) {
  const outcomeTargets = products.flatMap(({ id, name, outcomeProviders }) =>
    outcomeProviders.map((provider) => ({ productId: id, name, provider })),
  );
  const months = listOutcomeMonths({ today, entered: outcomes.map(({ month }) => month) });

  return (
    <div className="space-y-14">
      {reviewCandidates.length > 0 ? (
        <Section title="見直しの候補">
          <ul className="divide-y divide-border border-y border-border">
            {reviewCandidates.map(({ postId, label, reasons }) => (
              <li key={postId} className="pb-2 text-sm sm:py-3">
                <Link
                  href={`/lab/blog/manage/${postId}`}
                  className="inline-block py-3 font-medium underline underline-offset-4 wrap-anywhere hover:text-primary sm:py-0 sm:pb-1"
                >
                  {label}
                </Link>
                <ul className="text-muted-foreground wrap-anywhere">
                  {reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="登録した商品">
        {products.length > 0 ? (
          <ul className="divide-y divide-border border-y border-border">
            {products.map((product) => (
              <ManagedProductRow key={product.id} product={product} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">商品はまだありません</p>
        )}
      </Section>

      {products.length > 0 ? (
        <Section title="リンクのクリック数">
          <div className="space-y-8">
            <ClickTable
              title="商品"
              rows={products.map(({ id, name, clicks }) => ({ id, label: name, ...clicks }))}
            />
            {postClicks.length > 0 ? (
              <ClickTable
                title="記事"
                rows={postClicks.map(({ postId, ...row }) => ({
                  ...row,
                  id: postId,
                  href: `/lab/blog/manage/${postId}`,
                }))}
              />
            ) : null}
          </div>
        </Section>
      ) : null}

      {outcomeTargets.length > 0 ? (
        <Section title="提携先で確定した成果">
          <OutcomeEditor
            targets={outcomeTargets}
            outcomes={outcomes}
            months={months}
            // 成果は翌月以降に確定するので、先月を最初に開く
            initialMonth={months[1]}
          />
        </Section>
      ) : null}
    </div>
  );
}
