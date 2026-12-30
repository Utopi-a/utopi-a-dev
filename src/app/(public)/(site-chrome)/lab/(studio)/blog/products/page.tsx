import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";
import { getProductsOverview } from "@/features/blog/products/products-overview";
import { AddProductButton } from "@/features/blog/products/products-view/add-product-button";
import { ProductsManageView } from "@/features/blog/products/products-view/products-manage-view";
import { getTokyoIsoDate } from "@/lib/date/get-tokyo-iso-date";

export const metadata: Metadata = {
  title: "ブログの商品",
  robots: { index: false, follow: false },
};

export default async function LabBlogProductsPage() {
  const owner = await resolveBlogOwner();
  if (!owner.ok && owner.code === "unauthenticated") {
    redirect("/login?next=/lab/blog/products");
  }

  const heading = <h1 className="text-2xl font-semibold tracking-tight">ブログの商品</h1>;
  if (!owner.ok) {
    return (
      <div className="space-y-4">
        {heading}
        <p className="text-sm text-muted-foreground">{owner.error}</p>
      </div>
    );
  }

  const now = new Date();
  const overview = await getProductsOverview({ owner: owner.value, now });

  return (
    <div className="space-y-8 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {heading}
          <Link
            href="/lab/blog/manage"
            className="inline-flex min-h-11 items-center text-sm text-muted-foreground hover:text-foreground"
          >
            ブログ管理
          </Link>
        </div>
        <AddProductButton />
      </div>
      <ProductsManageView overview={overview} today={getTokyoIsoDate({ now })} />
    </div>
  );
}
