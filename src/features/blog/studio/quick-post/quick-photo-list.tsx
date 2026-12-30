import { Loader2Icon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import type { PhotoItem } from "./use-quick-photos";

export function QuickPhotoList({
  items,
  isLocked,
  onChangeAlt,
  onRetry,
  onRemove,
}: {
  items: PhotoItem[];
  isLocked: boolean;
  onChangeAlt: (options: { key: string; alt: string }) => void;
  onRetry: (options: { key: string }) => void;
  onRemove: (options: { key: string }) => void;
}) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-4 space-y-3">
      {items.map(({ key, alt, previewUrl, upload }, index) => (
        <li key={key} className="flex items-center gap-3">
          <span className="relative size-16 shrink-0 overflow-hidden rounded-sm bg-muted">
            {/* biome-ignore lint/performance/noImgElement: 未公開の写真を /_next/image の共有 cache に残さない */}
            <img
              src={previewUrl}
              alt=""
              className={cn("size-full object-cover", upload.type !== "uploaded" && "opacity-50")}
            />
            {upload.type === "uploading" ? (
              <Loader2Icon
                aria-hidden
                className="absolute inset-0 m-auto size-5 animate-spin motion-reduce:animate-none"
              />
            ) : null}
          </span>
          <div className="min-w-0 flex-1">
            {upload.type === "failed" ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <p role="alert" className="text-destructive">
                  写真を送れませんでした。{upload.error}
                </p>
                <Button variant="outline" className="h-11" onClick={() => onRetry({ key })}>
                  やり直す
                </Button>
              </div>
            ) : (
              <Input
                aria-label={`写真 ${index + 1} の説明`}
                className="h-11"
                value={alt}
                maxLength={300}
                readOnly={isLocked}
                placeholder="写真の説明（任意）"
                onChange={(event) => onChangeAlt({ key, alt: event.target.value })}
              />
            )}
          </div>
          <Button
            variant="ghost"
            className="size-11"
            aria-label={`写真 ${index + 1} を外す`}
            disabled={isLocked}
            onClick={() => onRemove({ key })}
          >
            <XIcon aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  );
}
