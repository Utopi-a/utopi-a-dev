"use client";

import { CopyIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  archiveProductAction,
  resumeProductAction,
} from "@/features/blog/products/product-actions";
import type { ProductOverview } from "@/features/blog/products/products-overview";
import { ProductFormDialog } from "@/features/blog/products/products-view/product-form-dialog";

type RowMessage = { kind: "status" | "error"; text: string };

export function ManagedProductRow({ product }: { product: ProductOverview }) {
  const { id, name, description, imageUrl, links, isArchived, usages } = product;
  const router = useRouter();
  const [isEditing, setIsEditing] = useState(false);
  const [message, setMessage] = useState<RowMessage | null>(null);
  const [isPending, startTransition] = useTransition();
  const directive = `::product[${id}]`;

  async function copyDirective() {
    try {
      await navigator.clipboard.writeText(directive);
      setMessage({ kind: "status", text: "コピーしました" });
    } catch {
      setMessage({
        kind: "error",
        text: "コピーできませんでした。文字を選んでコピーしてください。",
      });
    }
  }

  function toggleArchived() {
    setMessage(null);
    startTransition(async () => {
      try {
        const result = isArchived ? await resumeProductAction(id) : await archiveProductAction(id);
        if (!result.ok) {
          setMessage({ kind: "error", text: result.error });
          return;
        }
        router.refresh();
      } catch {
        setMessage({ kind: "error", text: "変更できませんでした。もう一度お試しください。" });
      }
    });
  }

  return (
    <li className="flex gap-4 py-6">
      {imageUrl ? (
        // biome-ignore lint/performance/noImgElement: 取り下げた画像を /_next/image の共有 cache に残さない
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-16 shrink-0 rounded-md bg-muted object-contain sm:size-20"
        />
      ) : null}
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 font-semibold wrap-anywhere">{name}</h3>
          {isArchived ? <Badge variant="secondary">取り扱い終了</Badge> : null}
        </div>
        {description ? (
          <p className="text-sm whitespace-pre-line text-muted-foreground wrap-anywhere">
            {description}
          </p>
        ) : null}
        <dl className="grid gap-x-4 text-sm sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-y-1">
          <dt className="text-muted-foreground">リンク</dt>
          <dd className="mb-2 wrap-anywhere sm:mb-0">
            {links.length > 0
              ? links
                  .map(({ provider, affiliate }) => (affiliate ? `${provider}（広告）` : provider))
                  .join("、")
              : "なし"}
          </dd>
          <dt className="text-muted-foreground">使っている記事</dt>
          <dd className="wrap-anywhere">
            {usages.length > 0 ? (
              <ul className="sm:space-y-1">
                {usages.map(({ postId, label, isPublished }) => (
                  <li key={postId}>
                    <Link
                      href={`/lab/blog/manage/${postId}`}
                      className="inline-block py-3 underline underline-offset-4 hover:text-primary sm:py-0"
                    >
                      {label}
                    </Link>
                    {isPublished ? null : <span className="text-muted-foreground">（下書き）</span>}
                  </li>
                ))}
              </ul>
            ) : (
              "なし"
            )}
          </dd>
        </dl>
        <div className="-ml-2.5 flex flex-wrap items-center gap-x-1">
          <Button
            type="button"
            variant="ghost"
            size="lg"
            aria-label={`${directive} をコピー`}
            onClick={copyDirective}
            className="h-11 max-w-full font-normal text-muted-foreground sm:mr-auto sm:h-9"
          >
            <CopyIcon aria-hidden="true" />
            <code className="truncate select-text">{directive}</code>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="lg"
            aria-label={`${name}を編集`}
            className="h-11 sm:h-9"
            disabled={isPending}
            onClick={() => {
              setMessage(null);
              setIsEditing(true);
            }}
          >
            編集
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="lg"
            aria-label={isArchived ? `${name}の取り扱いを再開` : `${name}の取り扱いを終了`}
            className="h-11 font-normal text-muted-foreground sm:h-9"
            disabled={isPending}
            onClick={toggleArchived}
          >
            {isArchived ? "取り扱いを再開" : "取り扱いを終了"}
          </Button>
        </div>
        {message ? (
          <p
            role={message.kind === "error" ? "alert" : "status"}
            className={
              message.kind === "error"
                ? "text-sm text-destructive"
                : "text-sm text-muted-foreground"
            }
          >
            {message.text}
          </p>
        ) : null}
      </div>
      {isEditing ? (
        <ProductFormDialog product={product} onClose={() => setIsEditing(false)} />
      ) : null}
    </li>
  );
}
