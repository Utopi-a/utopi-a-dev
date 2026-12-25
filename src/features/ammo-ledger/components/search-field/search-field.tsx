"use client";

import { SearchIcon, XIcon } from "lucide-react";
import { useRef } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";

type SearchFieldProps = {
  /** 入力例を兼ねた名前。例: 名前・都道府県・市区町村で検索 */
  label: string;
  value: string;
  onChange: ({ value }: { value: string }) => void;
  className?: string;
};

export function SearchField({ label, value, onChange, className }: SearchFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className={cn("relative", className)}>
      <SearchIcon
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange({ value: event.target.value })}
        onKeyDown={(event) => {
          // 入力のたびに絞り込んでいるため、検索キーではキーボードを閉じて結果を見せる。変換の確定では閉じない。
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        className="h-11 px-9 text-ellipsis sm:h-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          aria-label="検索語を消す"
          onClick={() => {
            onChange({ value: "" });
            inputRef.current?.focus();
          }}
          className="absolute inset-y-0 right-0 flex w-11 touch-manipulation items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:w-9"
        >
          <XIcon aria-hidden className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
