"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/cn";

const notations = [
  { id: "hiragana", text: "ゆーとぴあ", initial: "ゆ", label: "ひらがなで表示" },
  { id: "katakana", text: "ユートピア", initial: "ユ", label: "カタカナで表示" },
  { id: "latin", text: "utopi-a", initial: "u", label: "英字で表示" },
] as const;

/** 縦組みの名前。名前を押すか下の 3 つの字を押すと表記が替わる。読み上げの名前は表記によらず一定にする */
export function NameVariants({ className }: { className?: string }) {
  const [index, setIndex] = useState(0);

  const show = (nextIndex: number) => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduceMotion) {
      setIndex(nextIndex);
      return;
    }
    // 画面が非表示などで演出だけが中断されても、表記の切り替えは完了している
    document.startViewTransition(() => flushSync(() => setIndex(nextIndex))).ready.catch(() => {});
  };

  return (
    <div className={cn("name-block", className)}>
      <h1 className="name-title">
        <button
          type="button"
          className="name-button"
          aria-label={notations[0].text}
          onClick={() => show((index + 1) % notations.length)}
        >
          {notations[index].text}
        </button>
      </h1>
      <div className="name-switch">
        {notations.map(({ id, initial, label }, notationIndex) => (
          <button
            key={id}
            type="button"
            aria-label={label}
            aria-pressed={notationIndex === index}
            onClick={() => show(notationIndex)}
          >
            {initial}
          </button>
        ))}
      </div>
    </div>
  );
}
