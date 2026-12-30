"use client";

import { PlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { BlogProductLink } from "@/db/schema/blog";
import type { UploadedAsset } from "@/features/blog/assets/asset-url";
import { createProductAction, updateProductAction } from "@/features/blog/products/product-actions";
import { MAX_PRODUCT_LINKS, MAX_PROVIDER_LENGTH } from "@/features/blog/products/product-input";
import type { ProductOverview } from "@/features/blog/products/products-overview";

type LinkField = BlogProductLink & { key: string };

function createLinkField(): LinkField {
  return { key: crypto.randomUUID(), provider: "", url: "", affiliate: false };
}

async function uploadProductImage({ file }: { file: File }) {
  const form = new FormData();
  form.set("file", file);
  const response = await fetch("/api/blog/assets", { method: "POST", body: form });
  if (!response.ok) throw new Error("upload failed");
  const { asset } = (await response.json()) as { asset: UploadedAsset };
  return asset;
}

export function ProductFormDialog({
  product,
  onClose,
}: {
  /** null なら新しい商品を登録する */
  product: ProductOverview | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const formId = useId();
  const [id, setId] = useState(product?.id ?? "");
  const [name, setName] = useState(product?.name ?? "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [image, setImage] = useState(
    product?.image && product.imageUrl ? { id: product.image.id, url: product.imageUrl } : null,
  );
  const [links, setLinks] = useState<LinkField[]>(() =>
    product
      ? product.links.map((link) => ({ ...link, key: crypto.randomUUID() }))
      : [createLinkField()],
  );
  const [error, setError] = useState<string | null>(null);
  const [isUploading, startUploading] = useTransition();
  const [isSaving, startSaving] = useTransition();

  function updateLink({ key, change }: { key: string; change: Partial<BlogProductLink> }) {
    setLinks((current) =>
      current.map((link) => (link.key === key ? { ...link, ...change } : link)),
    );
  }

  function changeImage({ file }: { file: File }) {
    setError(null);
    startUploading(async () => {
      try {
        const asset = await uploadProductImage({ file });
        setImage({ id: asset.id, url: asset.url });
      } catch {
        setError("画像を保存できませんでした。もう一度選んでください。");
      }
    });
  }

  function save(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startSaving(async () => {
      const input = {
        id,
        name,
        description,
        assetId: image?.id ?? null,
        links: links.map(({ provider, url, affiliate }) => ({ provider, url, affiliate })),
      };
      try {
        const result = product
          ? await updateProductAction(input)
          : await createProductAction(input);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        router.refresh();
        onClose();
      } catch {
        setError("保存できませんでした。通信を確かめて、もう一度お試しください。");
      }
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        // 入力の途中で外側に触れても、書いた内容を失わないようにする
        onInteractOutside={(event) => event.preventDefault()}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl *:data-[slot=dialog-close]:top-3 *:data-[slot=dialog-close]:right-3 *:data-[slot=dialog-close]:grid *:data-[slot=dialog-close]:size-11 *:data-[slot=dialog-close]:place-items-center"
      >
        <DialogHeader>
          <DialogTitle>{product ? "商品を編集" : "商品を追加"}</DialogTitle>
        </DialogHeader>
        <form id={formId} onSubmit={save} className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor={`${formId}-name`}>商品名</Label>
            <Input
              id={`${formId}-name`}
              className="h-11 sm:h-9"
              value={name}
              required
              maxLength={120}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          {product ? null : (
            <div className="space-y-2">
              <Label htmlFor={`${formId}-id`}>ID（登録後は変更不可）</Label>
              <Input
                id={`${formId}-id`}
                className="h-11 sm:h-9"
                value={id}
                required
                maxLength={60}
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                title="英小文字と数字を、ハイフンでつないでください"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setId(event.target.value)}
              />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor={`${formId}-description`}>説明</Label>
            <Textarea
              id={`${formId}-description`}
              value={description}
              maxLength={500}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`${formId}-image`}>画像</Label>
            <div className="flex flex-wrap items-center gap-3">
              {image ? (
                // biome-ignore lint/performance/noImgElement: 取り下げた画像を /_next/image の共有 cache に残さない
                <img
                  src={image.url}
                  alt=""
                  className="size-16 shrink-0 rounded-md bg-muted object-contain"
                />
              ) : null}
              <Input
                id={`${formId}-image`}
                type="file"
                className="h-11 min-w-40 flex-1 file:h-full sm:h-9"
                accept="image/jpeg,image/png,image/webp"
                disabled={isUploading || isSaving}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) changeImage({ file });
                }}
              />
              {image ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  className="h-11 text-muted-foreground sm:h-9"
                  onClick={() => setImage(null)}
                >
                  外す
                </Button>
              ) : null}
            </div>
            {isUploading ? (
              <p role="status" className="text-sm text-muted-foreground">
                画像を保存しています
              </p>
            ) : null}
          </div>
          <fieldset>
            <legend className="text-sm font-medium">リンク</legend>
            {links.map(({ key, provider, url, affiliate }, index) => (
              <div key={key} className="space-y-2 border-b border-border py-4 first-of-type:pt-3">
                <div className="flex gap-2">
                  <Input
                    aria-label={`リンク ${index + 1} の提供元`}
                    className="h-11 sm:h-9"
                    placeholder="提供元（公式など）"
                    value={provider}
                    required
                    maxLength={MAX_PROVIDER_LENGTH}
                    onChange={(event) =>
                      updateLink({ key, change: { provider: event.target.value } })
                    }
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="lg"
                    aria-label={`リンク ${index + 1} を削除`}
                    className="h-11 text-muted-foreground sm:h-9"
                    onClick={() =>
                      setLinks((current) => current.filter((link) => link.key !== key))
                    }
                  >
                    削除
                  </Button>
                </div>
                <Input
                  type="url"
                  className="h-11 sm:h-9"
                  aria-label={`リンク ${index + 1} の URL`}
                  placeholder="https://"
                  value={url}
                  required
                  maxLength={2000}
                  pattern="https://.+"
                  title="https:// で始まる URL を入力してください"
                  onChange={(event) => updateLink({ key, change: { url: event.target.value } })}
                />
                <label className="flex min-h-11 w-fit items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={affiliate}
                    className="size-4 accent-primary"
                    onChange={(event) =>
                      updateLink({ key, change: { affiliate: event.target.checked } })
                    }
                  />
                  広告リンク
                </label>
              </div>
            ))}
            {links.length < MAX_PRODUCT_LINKS ? (
              <Button
                type="button"
                variant="ghost"
                size="lg"
                className="mt-2 -ml-2.5 h-11 sm:h-9"
                onClick={() => setLinks((current) => [...current, createLinkField()])}
              >
                <PlusIcon aria-hidden="true" />
                リンクを追加
              </Button>
            ) : null}
          </fieldset>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </form>
        <DialogFooter>
          <Button type="button" variant="ghost" size="lg" className="h-11 sm:h-9" onClick={onClose}>
            やめる
          </Button>
          <Button
            type="submit"
            form={formId}
            size="lg"
            className="h-11 px-4 sm:h-9"
            disabled={isSaving || isUploading}
          >
            {isSaving ? "保存中" : "保存"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
