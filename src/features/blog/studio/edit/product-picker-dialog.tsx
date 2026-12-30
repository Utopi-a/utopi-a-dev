"use client";

import Link from "next/link";
import { useRef } from "react";
import type { BlogProduct } from "@/features/blog/model";
import { StudioDialog } from "../studio-dialog";

export function ProductPickerDialog({
  open,
  onOpenChange,
  products,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: BlogProduct[];
  onPick: (options: { productId: string }) => void;
}) {
  const pickedIdRef = useRef<string | null>(null);
  const available = products.filter((product) => !product.isArchived);
  return (
    <StudioDialog
      open={open}
      onOpenChange={onOpenChange}
      title="商品を入れる"
      onCloseAutoFocus={(event) => {
        // 閉じる処理がフォーカスを戻した後でないと、カーソル位置へ入れられない
        const productId = pickedIdRef.current;
        if (!productId) return;
        pickedIdRef.current = null;
        event.preventDefault();
        onPick({ productId });
      }}
    >
      {available.length > 0 ? (
        <ul className="divide-y">
          {available.map((product) => (
            <li key={product.id}>
              <button
                type="button"
                className="w-full rounded-md px-2 py-3 text-left hover:bg-muted"
                onClick={() => {
                  pickedIdRef.current = product.id;
                  onOpenChange(false);
                }}
              >
                <span className="block font-medium">{product.name}</span>
                <span className="block text-sm text-muted-foreground">{product.id}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          登録した商品がありません。
          <Link
            href="/lab/blog/products"
            className="ml-1 text-primary underline underline-offset-4"
          >
            商品を登録する
          </Link>
        </p>
      )}
    </StudioDialog>
  );
}
