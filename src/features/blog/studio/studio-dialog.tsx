"use client";

import type { ComponentProps, ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/cn";
import { siteFontVariables } from "@/lib/theme/site-fonts";

/** 長い差分でも操作ボタンが画面の外へ出ないよう、中身だけをスクロールさせる。 */
export function StudioDialog({
  open,
  onOpenChange,
  title,
  description,
  footer,
  className,
  children,
  ...contentProps
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
} & Pick<ComponentProps<typeof DialogContent>, "onOpenAutoFocus" | "onCloseAutoFocus">) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // body 直下へポータルされ、レイアウトの書体を継承しない
        className={cn(
          "site flex max-h-[calc(100dvh-2rem)] flex-col gap-4 rounded-lg p-5 text-base sm:p-6",
          // 閉じるボタンの見た目は変えず、押せる範囲を 44px にする
          "*:data-[slot=dialog-close]:top-2.5 *:data-[slot=dialog-close]:right-2.5 *:data-[slot=dialog-close]:grid *:data-[slot=dialog-close]:size-11 *:data-[slot=dialog-close]:place-items-center sm:*:data-[slot=dialog-close]:top-3.5",
          siteFontVariables,
          className,
        )}
        {...(description ? {} : { "aria-describedby": undefined })}
        {...contentProps}
      >
        <DialogTitle className="pr-10 leading-snug">{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : null}
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-1">{children}</div>
        {footer ? (
          <DialogFooter className="flex-row flex-wrap items-center justify-end gap-2 border-t pt-4 *:data-[slot=button]:h-11 *:data-[slot=button]:px-4">
            {footer}
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
