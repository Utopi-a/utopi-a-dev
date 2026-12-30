"use client";

import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ProductFormDialog } from "@/features/blog/products/products-view/product-form-dialog";

export function AddProductButton() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button type="button" size="lg" className="h-11 px-4 sm:h-9" onClick={() => setIsOpen(true)}>
        <PlusIcon aria-hidden="true" />
        商品を追加
      </Button>
      {isOpen ? <ProductFormDialog product={null} onClose={() => setIsOpen(false)} /> : null}
    </>
  );
}
