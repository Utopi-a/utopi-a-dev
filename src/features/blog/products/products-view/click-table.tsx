import Link from "next/link";
import type { ClickTotals } from "@/features/blog/products/products-overview";
import { cn } from "@/lib/cn";

const numberFormat = new Intl.NumberFormat("ja-JP");

export function ClickTable({
  title,
  rows,
}: {
  title: string;
  rows: (ClickTotals & { id: string; label: string; href?: string })[];
}) {
  return (
    <table className="w-full table-fixed text-sm">
      <thead>
        <tr className="border-b border-border text-xs text-muted-foreground">
          <th scope="col" className="py-2 text-left font-medium">
            {title}
          </th>
          <th scope="col" className="w-20 py-2 text-right font-medium sm:w-28">
            直近 30 日
          </th>
          <th scope="col" className="w-16 py-2 text-right font-medium sm:w-28">
            全期間
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ id, label, href, recent, total }) => (
          <tr key={id} className="border-b border-border">
            <th
              scope="row"
              className={cn(
                "pr-3 text-left font-normal wrap-anywhere sm:py-2.5",
                !href && "py-2.5",
              )}
            >
              {href ? (
                <Link
                  href={href}
                  className="inline-block py-3 underline underline-offset-4 hover:text-primary sm:py-0"
                >
                  {label}
                </Link>
              ) : (
                label
              )}
            </th>
            <td className="py-2.5 text-right tabular-nums">{numberFormat.format(recent)}</td>
            <td className="py-2.5 text-right tabular-nums">{numberFormat.format(total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
