import { receiveProductClick } from "@/features/blog/products/product-click";

export async function POST(request: Request) {
  return receiveProductClick({ request });
}
