"use client";

import { MessageSquarePlusIcon, MessageSquareTextIcon } from "lucide-react";
import { type RefObject, useLayoutEffect, useState } from "react";
import { cn } from "@/lib/cn";

type BlockBox = { index: number; top: number; height: number; label: string };

function measureBlocks({ container }: { container: HTMLElement }): BlockBox[] {
  const origin = container.getBoundingClientRect();
  const boxes = new Map<number, BlockBox>();
  for (const element of container.querySelectorAll<HTMLElement>("[data-block]")) {
    const index = Number(element.dataset.block);
    const { top, height } = element.getBoundingClientRect();
    if (boxes.has(index) || height === 0) continue;
    const text = element.textContent?.trim() || element.querySelector("img")?.alt || "図";
    boxes.set(index, { index, top: top - origin.top, height, label: text.slice(0, 30) });
  }
  return [...boxes.values()];
}

/**
 * 段落の横に置くメモのボタン。本文は公開ページと同じ描画のまま手を加えず、位置を測って上に重ねる。
 * isPicking の間は段落の全面をボタンにし、本文のリンクより先に受け取る。
 */
export function BlockPins({
  containerRef,
  renderKey,
  notedBlocks,
  isPicking,
  onSelect,
}: {
  containerRef: RefObject<HTMLElement | null>;
  /** 本文を描画し直したことを知らせる値 */
  renderKey: unknown;
  notedBlocks: ReadonlySet<number>;
  isPicking: boolean;
  onSelect: (blockIndex: number) => void;
}) {
  const [boxes, setBoxes] = useState<BlockBox[]>([]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 描画し直した本文を測り直す
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => setBoxes(measureBlocks({ container }));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef, renderKey]);

  return (
    <div className="pointer-events-none absolute inset-0">
      {boxes.map(({ index, top, height, label }) => {
        const hasNote = notedBlocks.has(index);
        const Icon = hasNote ? MessageSquareTextIcon : MessageSquarePlusIcon;
        return (
          <button
            key={index}
            type="button"
            aria-label={`${hasNote ? "メモあり" : "メモ"}: ${label}`}
            title="この段落にメモ"
            onClick={() => onSelect(index)}
            style={isPicking ? { top: top - 4, height: height + 8 } : { top }}
            className={cn(
              "pointer-events-auto absolute rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              isPicking
                ? "inset-x-[-0.5rem] border border-dashed border-primary/60 hover:bg-primary/8 active:bg-primary/12"
                : "left-[calc(100%+var(--pin-gap,0.5rem))] hidden size-9 place-items-center text-muted-foreground/60 transition-colors hover:bg-accent hover:text-primary focus-visible:text-primary lg:grid",
              hasNote && "bg-accent text-primary",
              hasNote && isPicking && "bg-primary/8",
            )}
          >
            {isPicking ? null : <Icon aria-hidden className="size-4.5" />}
          </button>
        );
      })}
    </div>
  );
}
