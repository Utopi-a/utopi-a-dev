"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveProductOutcomeAction } from "@/features/blog/products/product-actions";
import type { ProductOutcome } from "@/features/blog/products/products-overview";

const numberFormat = new Intl.NumberFormat("ja-JP");
const maxOutcome = 2_147_483_647;

type OutcomeTarget = { productId: string; name: string; provider: string };

function formatMonth({ month }: { month: string }) {
  const [year, monthNumber] = month.split("-");
  return `${year}年${Number(monthNumber)}月`;
}

function OutcomeRow({
  target: { productId, name, provider },
  month,
  outcome,
}: {
  target: OutcomeTarget;
  month: string;
  outcome: ProductOutcome | null;
}) {
  const router = useRouter();
  const inputId = useId();
  const [orders, setOrders] = useState(outcome ? String(outcome.orders) : "");
  const [revenueYen, setRevenueYen] = useState(outcome ? String(outcome.revenueYen) : "");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, startSaving] = useTransition();

  function save(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startSaving(async () => {
      try {
        const result = await saveProductOutcomeAction({
          productId,
          provider,
          month,
          orders: Number(orders),
          revenueYen: Number(revenueYen),
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        router.refresh();
      } catch {
        setError("保存できませんでした。もう一度お試しください。");
      }
    });
  }

  return (
    <li className="space-y-4 py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <h3 className="min-w-0 font-medium wrap-anywhere">
          {name}
          <span className="ml-2 font-normal text-muted-foreground">{provider}</span>
        </h3>
        <span role="status" className="tabular-nums">
          {outcome ? (
            `${numberFormat.format(outcome.orders)} 件、${numberFormat.format(outcome.revenueYen)} 円`
          ) : (
            <span className="text-muted-foreground">未入力</span>
          )}
        </span>
      </div>
      <form
        aria-label={`${name}、${provider} の成果`}
        onSubmit={save}
        className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[10rem_10rem_auto] sm:justify-start"
      >
        <div className="space-y-1.5">
          <Label htmlFor={`${inputId}-orders`}>注文数</Label>
          <Input
            id={`${inputId}-orders`}
            type="number"
            inputMode="numeric"
            min={0}
            max={maxOutcome}
            className="h-11 tabular-nums sm:h-9"
            step={1}
            required
            value={orders}
            onChange={(event) => setOrders(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${inputId}-revenue`}>報酬（円）</Label>
          <Input
            id={`${inputId}-revenue`}
            type="number"
            inputMode="numeric"
            min={0}
            max={maxOutcome}
            className="h-11 tabular-nums sm:h-9"
            step={1}
            required
            value={revenueYen}
            onChange={(event) => setRevenueYen(event.target.value)}
          />
        </div>
        <Button
          type="submit"
          variant="outline"
          size="lg"
          disabled={isSaving}
          className="col-span-2 h-11 px-4 sm:col-span-1 sm:h-9"
        >
          {isSaving ? "保存中" : "保存"}
        </Button>
      </form>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </li>
  );
}

export function OutcomeEditor({
  targets,
  outcomes,
  months,
  initialMonth,
}: {
  targets: OutcomeTarget[];
  outcomes: ProductOutcome[];
  months: string[];
  initialMonth: string;
}) {
  const monthId = useId();
  const [month, setMonth] = useState(initialMonth);

  return (
    <div>
      <div className="flex items-center gap-3">
        <Label htmlFor={monthId}>対象の月</Label>
        <select
          id={monthId}
          value={month}
          onChange={(event) => setMonth(event.target.value)}
          className="h-11 rounded-md border border-input bg-background px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:h-9 md:text-sm"
        >
          {months.map((value) => (
            <option key={value} value={value}>
              {formatMonth({ month: value })}
            </option>
          ))}
        </select>
      </div>
      <ul className="mt-4 divide-y divide-border border-y border-border">
        {targets.map((target) => (
          <OutcomeRow
            key={`${target.productId} ${target.provider} ${month}`}
            target={target}
            month={month}
            outcome={
              outcomes.find(
                (outcome) =>
                  outcome.productId === target.productId &&
                  outcome.provider === target.provider &&
                  outcome.month === month,
              ) ?? null
            }
          />
        ))}
      </ul>
    </div>
  );
}
