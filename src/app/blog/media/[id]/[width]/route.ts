import { serveAsset } from "@/features/blog/assets/serve-asset";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; width: string }> },
) {
  return serveAsset(await params);
}
