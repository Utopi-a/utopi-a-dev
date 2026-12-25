"use client";

import type { FocusEvent } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { packagingDefaults } from "@/features/ammo-ledger/transactions/compute-rounds/compute-rounds";

type PackagingFieldsProps = {
  outerBoxCount: string;
  boxCount: string;
  looseRounds: string;
  onOuterBoxCountChange: (value: string) => void;
  onBoxCountChange: (value: string) => void;
  onLooseRoundsChange: (value: string) => void;
  /** 3つの数量を1つの状態で持つフォームでは、続けて呼ぶと先の変更が失われるため、まとめて 0 に戻す処理を渡す */
  onReset?: () => void;
  looseLabel?: string;
  /** 同じ画面に複数のフォームがあるとき、ラベルと入力欄を正しく結び付けるための接頭辞 */
  idPrefix?: string;
};

// 初期値の 0 を消さずに上書き入力できるよう、フォーカス時に全選択する。
function selectAllOnFocus(event: FocusEvent<HTMLInputElement>) {
  event.currentTarget.select();
}

const boxCountSteps = [-1, 1, 2, 4];
const looseRoundsSteps = [-5, -1, 1, 5];

/** 数字キーボードを開かずに数量を増減するボタンの列 */
function CountStepper({
  label,
  steps,
  value,
  min = Number.NEGATIVE_INFINITY,
  onChange,
}: {
  label: string;
  steps: number[];
  value: string;
  min?: number;
  onChange: (value: string) => void;
}) {
  const count = Number(value) || 0;
  return (
    <div className="flex items-center gap-2">
      <span aria-hidden className="w-8 shrink-0 text-xs text-muted-foreground">
        {label}
      </span>
      <div className="grid min-w-0 flex-1 grid-cols-4 gap-2 sm:max-w-xs">
        {steps.map((step) => {
          const stepLabel = step > 0 ? `+${step}` : String(step);
          return (
            <button
              key={step}
              type="button"
              aria-label={`${label} ${stepLabel}`}
              disabled={step < 0 && count <= min}
              onClick={() => onChange(String(Math.max(min, count + step)))}
              className="h-11 touch-manipulation rounded-md border border-border bg-background text-base font-medium tabular-nums transition-colors outline-none select-none hover:bg-muted focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-muted disabled:opacity-40 sm:h-9 sm:text-sm"
            >
              {stepLabel}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PackagingFields({
  outerBoxCount,
  boxCount,
  looseRounds,
  onOuterBoxCountChange,
  onBoxCountChange,
  onLooseRoundsChange,
  onReset = () => {
    onOuterBoxCountChange("0");
    onBoxCountChange("0");
    onLooseRoundsChange("0");
  },
  looseLabel = "バラ",
  idPrefix,
}: PackagingFieldsProps) {
  const fieldId = (name: string) => (idPrefix ? `${idPrefix}-${name}` : name);
  const hasCount = [outerBoxCount, boxCount, looseRounds].some((value) => Number(value) !== 0);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-2">
          <Label htmlFor={fieldId("outer-box-count")}>大箱</Label>
          <Input
            id={fieldId("outer-box-count")}
            type="number"
            min={0}
            inputMode="numeric"
            className="h-11 text-base tabular-nums sm:h-9 sm:text-sm"
            value={outerBoxCount}
            onFocus={selectAllOnFocus}
            onChange={(e) => onOuterBoxCountChange(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={fieldId("box-count")}>小箱</Label>
          <Input
            id={fieldId("box-count")}
            type="number"
            min={0}
            inputMode="numeric"
            className="h-11 text-base tabular-nums sm:h-9 sm:text-sm"
            value={boxCount}
            onFocus={selectAllOnFocus}
            onChange={(e) => onBoxCountChange(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={fieldId("loose-rounds")}>{looseLabel}</Label>
          {/* バラはマイナスで調整できるため、記号を入力できる通常の数値キーボードにする。 */}
          <Input
            id={fieldId("loose-rounds")}
            type="number"
            className="h-11 text-base tabular-nums sm:h-9 sm:text-sm"
            value={looseRounds}
            onFocus={selectAllOnFocus}
            onChange={(e) => onLooseRoundsChange(e.target.value)}
          />
        </div>
      </div>
      <div className="space-y-2">
        <CountStepper
          label="小箱"
          steps={boxCountSteps}
          min={0}
          value={boxCount}
          onChange={onBoxCountChange}
        />
        <CountStepper
          label="バラ"
          steps={looseRoundsSteps}
          value={looseRounds}
          onChange={onLooseRoundsChange}
        />
      </div>
      <div className="flex min-h-11 items-center justify-between gap-3 sm:min-h-9">
        <p className="text-xs text-muted-foreground">
          大箱1つ = 小箱{packagingDefaults.smallBoxesPerOuterBox}箱分として計算します。
        </p>
        {hasCount ? (
          <button
            type="button"
            onClick={onReset}
            className="min-h-11 shrink-0 touch-manipulation px-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline sm:min-h-9"
          >
            リセット
          </button>
        ) : null}
      </div>
    </div>
  );
}
