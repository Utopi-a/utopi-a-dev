"use client";

import { ImagePlusIcon, LinkIcon, ShoppingBagIcon } from "lucide-react";
import { type DragEvent, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { BlogPostDetail, BlogProduct } from "@/features/blog/model";
import { cn } from "@/lib/cn";
import type { Draft } from "../draft/use-draft";
import { type CardInput, toCardInput } from "./build-card-markdown";
import { CardDialog } from "./card-dialog";
import { imageFiles } from "./image-files";
import { insertText, surroundWithBlankLines } from "./insert-text";
import { markdownKeyDown } from "./markdown-input";
import { MarkdownTools } from "./markdown-tools";
import { ProductPickerDialog } from "./product-picker-dialog";
import { ruledFieldClass } from "./ruled-field-class";
import { SlugField } from "./slug-field";
import { TagsField } from "./tags-field";
import { uploadImage } from "./upload-image";

const insertButtonClass = "h-11 text-muted-foreground";

export function Editor({
  post,
  draft,
  products,
  tagSuggestions,
  onSlugChanged,
}: {
  post: Pick<BlogPostDetail, "id" | "kind" | "slug" | "publishedAt">;
  draft: Draft;
  products: BlogProduct[];
  tagSuggestions?: string[];
  onSlugChanged: (slug: string) => void;
}) {
  const id = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isPickingProduct, setIsPickingProduct] = useState(false);
  const [cardInput, setCardInput] = useState<CardInput | null>(null);
  const { content, change } = draft;

  const insertBlock = ({ text }: { text: string }) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    insertText({ textarea, text: surroundWithBlankLines({ textarea, text }) });
  };

  const openCardDialog = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const { value, selectionStart, selectionEnd } = textarea;
    setCardInput(toCardInput({ selection: value.slice(selectionStart, selectionEnd) }));
  };

  const addImages = async ({ files }: { files: File[] }) => {
    if (files.length === 0) return;
    setUploadErrors([]);
    setUploadingCount((count) => count + files.length);
    for (const file of files) {
      const result = await uploadImage({ file });
      setUploadingCount((count) => count - 1);
      const textarea = textareaRef.current;
      if (!result.ok) {
        setUploadErrors((errors) => [...errors, `${file.name}: ${result.error}`]);
        continue;
      }
      if (textarea) {
        // alt を続けて書けるよう、角括弧の中にカーソルを置く
        insertText({ textarea, text: `![](${result.asset.url})`, selectAt: 2 });
      }
    }
  };

  const handleDrop = (event: DragEvent) => {
    setIsDragging(false);
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    void addImages({ files: imageFiles({ files: event.dataTransfer.files }) });
  };

  return (
    <>
      <section
        aria-label="編集"
        className="flex min-w-0 flex-col gap-5"
        onCompositionStart={(event) => {
          if (event.currentTarget.contains(event.target as Node)) draft.handleCompositionStart();
        }}
        onCompositionEnd={(event) => {
          if (event.currentTarget.contains(event.target as Node)) draft.handleCompositionEnd();
        }}
      >
        {post.kind === "article" ? (
          <>
            <div className="space-y-1">
              <Label htmlFor={`${id}-title`}>題名</Label>
              <Input
                id={`${id}-title`}
                value={content.title}
                maxLength={200}
                className={cn("site-heading h-12", ruledFieldClass)}
                onChange={(event) => change({ title: event.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${id}-excerpt`}>概要</Label>
              <Textarea
                id={`${id}-excerpt`}
                value={content.excerpt}
                maxLength={500}
                className={cn("min-h-11", ruledFieldClass)}
                onChange={(event) => change({ excerpt: event.target.value })}
              />
            </div>
          </>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor={`${id}-tags`}>タグ</Label>
            <TagsField
              id={`${id}-tags`}
              tags={content.tags}
              suggestions={tagSuggestions}
              onChange={(tags) => change({ tags })}
            />
          </div>
          {post.publishedAt === null ? (
            <div className="space-y-1">
              <Label htmlFor={`${id}-slug`}>URL</Label>
              <SlugField
                id={`${id}-slug`}
                postId={post.id}
                slug={post.slug}
                onChanged={onSlugChanged}
              />
            </div>
          ) : null}
        </div>
        <div>
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <Label htmlFor={`${id}-body`}>Markdown</Label>
            <div className="-mx-2.5 flex">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(event) => {
                  void addImages({ files: imageFiles({ files: event.target.files }) });
                  event.target.value = "";
                }}
              />
              <Button
                variant="ghost"
                size="lg"
                className={insertButtonClass}
                onClick={() => fileInputRef.current?.click()}
              >
                <ImagePlusIcon aria-hidden />
                画像
              </Button>
              <Button
                variant="ghost"
                size="lg"
                className={insertButtonClass}
                onClick={() => setIsPickingProduct(true)}
              >
                <ShoppingBagIcon aria-hidden />
                商品
              </Button>
              <Button
                variant="ghost"
                size="lg"
                className={insertButtonClass}
                onClick={openCardDialog}
              >
                <LinkIcon aria-hidden />
                カード
              </Button>
            </div>
          </div>
          <fieldset
            aria-label="本文の書式"
            className="@container -mx-1 flex flex-wrap items-center border-t text-muted-foreground"
          >
            <MarkdownTools textareaRef={textareaRef} />
          </fieldset>
          <Textarea
            onKeyDown={markdownKeyDown}
            ref={textareaRef}
            id={`${id}-body`}
            value={content.body}
            spellCheck={false}
            className={cn(
              "field-sizing-fixed h-[60dvh] resize-none rounded-md bg-card shadow-none px-4 py-3.5 font-[ui-monospace,Menlo,Consolas,monospace] text-base leading-[1.85] tracking-normal md:text-[0.9375rem] lg:h-[calc(100dvh-14rem)]",
              isDragging && "border-primary ring-3 ring-primary/30",
            )}
            onChange={(event) => change({ body: event.target.value })}
            onPaste={(event) => {
              const files = imageFiles({ files: event.clipboardData.files });
              // 表計算などは文字と一緒に画像も渡すので、文字があれば文字を貼る
              if (files.length === 0 || event.clipboardData.types.includes("text/plain")) return;
              event.preventDefault();
              void addImages({ files });
            }}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes("Files")) return;
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
          />
          <p role="status" className="mt-1 text-sm text-muted-foreground empty:hidden">
            {uploadingCount > 0 ? `画像を送っています（残り ${uploadingCount} 枚）` : null}
          </p>
          {uploadErrors.length > 0 ? (
            <ul role="alert" className="mt-1 text-sm text-destructive">
              {uploadErrors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          ) : null}
        </div>
        <ProductPickerDialog
          open={isPickingProduct}
          onOpenChange={setIsPickingProduct}
          products={products}
          onPick={({ productId }) => insertBlock({ text: `::product[${productId}]` })}
        />
      </section>
      {/* 変換中に閉じると終了の通知が届かず、section の中では自動保存が止まったままになる */}
      {cardInput ? (
        <CardDialog
          initial={cardInput}
          onClose={() => setCardInput(null)}
          onInsert={({ markdown }) => insertBlock({ text: markdown })}
        />
      ) : null}
    </>
  );
}
