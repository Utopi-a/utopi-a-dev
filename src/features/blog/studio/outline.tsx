"use client";

import { useEffect, useState } from "react";
import type { TocItem } from "@/features/blog/markdown/render-markdown";
import { cn } from "@/lib/cn";

// サイトのヘッダーと操作の列に隠れない高さ
const READING_LINE_PX = 190;

export function Outline({ toc, onSelect }: { toc: TocItem[]; onSelect?: () => void }) {
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    const update = () => {
      let current = toc[0]?.id ?? null;
      for (const { id } of toc) {
        const heading = document.getElementById(id);
        if (heading && heading.getBoundingClientRect().top < READING_LINE_PX) current = id;
      }
      setActiveId(current);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [toc]);

  if (toc.length === 0) return null;
  return (
    <nav aria-labelledby="studio-outline">
      <h2 id="studio-outline" className="mb-2.5 text-sm font-semibold">
        目次
      </h2>
      <ul>
        {toc.map((item) => (
          <li key={item.id}>
            <a
              href={`#${encodeURIComponent(item.id)}`}
              aria-current={item.id === activeId ? "location" : undefined}
              onClick={(event) => {
                event.preventDefault();
                onSelect?.();
                // シートを閉じる処理がスクロールを戻すので、その後に動かす
                setTimeout(() => document.getElementById(item.id)?.scrollIntoView(), 50);
              }}
              className={cn(
                "flex min-h-11 items-center border-l border-border py-1.5 pl-3 text-sm leading-snug text-muted-foreground hover:text-foreground pointer-fine:min-h-0",
                item.depth === 3 && "pl-6",
                item.id === activeId && "border-primary font-medium text-foreground",
              )}
            >
              {item.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
