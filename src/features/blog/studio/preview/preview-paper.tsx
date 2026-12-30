"use client";

import Image from "next/image";
import { type RefObject, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { BlogPostKind } from "@/features/blog/model";
import { siteProfile } from "@/features/portfolio/site-config";
import { cn } from "@/lib/cn";
import { BlockPins } from "./block-pins";
import type { LivePreview } from "./use-live-preview";

const STATUS_LABELS = {
  draft: "下書き",
  published: "公開中",
  changed: "公開中（未公開の変更あり）",
} as const;

export type PublicationStatus = keyof typeof STATUS_LABELS;

export function PreviewPaper({
  kind,
  status,
  preview,
  isPhoneWidth = false,
  notes,
}: {
  kind: BlogPostKind;
  status: PublicationStatus;
  preview: LivePreview;
  isPhoneWidth?: boolean;
  notes?: {
    notedBlocks: ReadonlySet<number>;
    isPicking: boolean;
    onSelect: (blockIndex: number) => void;
  };
}) {
  const bodyRef: RefObject<HTMLDivElement | null> = useRef(null);
  const { title, body } = preview.source;
  const characterCount = body.replace(/\s/g, "").length;

  return (
    <article
      aria-label="プレビュー"
      className={cn(
        "min-w-0",
        isPhoneWidth &&
          // 文字の大きさは画面の幅で決まるので、枠の中だけ 390px の画面と同じ値にする
          "mx-auto w-[392px] max-w-full rounded-lg border bg-background px-4 py-6 [--pin-gap:1.75rem] [--site-step-3:1.74rem] [&_.blog-prose]:text-base [&_.blog-prose]:leading-[1.87]",
      )}
    >
      <p className="text-sm font-medium text-muted-foreground">{STATUS_LABELS[status]}</p>
      {kind === "article" ? (
        <h1 className="site-title mt-1.5 [overflow-wrap:anywhere]">
          {title.trim() || <span className="text-muted-foreground">題名がありません</span>}
        </h1>
      ) : null}
      <p className="mt-3 mb-7 flex items-center gap-2.5 text-sm text-muted-foreground">
        <Image
          src={siteProfile.avatarSrc}
          alt=""
          width={28}
          height={28}
          className="size-7 rounded-lg"
        />
        ゆーとぴあ
        <span>{characterCount.toLocaleString("ja-JP")} 字</span>
      </p>
      {preview.error ? (
        <div role="alert" className="mb-5 flex flex-wrap items-center gap-3 text-sm">
          <span className="text-destructive">{preview.error}</span>
          <Button variant="outline" className="h-11" onClick={preview.retry}>
            描画し直す
          </Button>
        </div>
      ) : null}
      {body.trim() ? (
        <div className="relative">
          <div
            ref={bodyRef}
            aria-busy={!preview.isCurrent}
            // 編集中は打つたびに薄くなると読みづらいので、確認の画面でだけ古い描画だと示す
            className={cn("blog-prose", notes && !preview.isCurrent && "opacity-40")}
          >
            {preview.content}
          </div>
          {notes && preview.isCurrent ? (
            <BlockPins containerRef={bodyRef} renderKey={preview.content} {...notes} />
          ) : null}
        </div>
      ) : (
        <p className="text-muted-foreground">本文がありません</p>
      )}
    </article>
  );
}
