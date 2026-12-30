import { listRecentAssets } from "@/features/blog/assets/find-assets";
import { uploadAsset } from "@/features/blog/assets/upload-asset";
import { describeError } from "@/features/blog/describe-error";
import type { BlogErrorCode, BlogFailure } from "@/features/blog/model";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";

// sharp と node:fs を使うので Node.js の実行環境で動かす
export const runtime = "nodejs";

const noStore = { "Cache-Control": "no-store" };

const statusByCode: Partial<Record<BlogErrorCode, number>> = {
  unauthenticated: 401,
  forbidden: 403,
  unavailable: 503,
};

function reject({ code, error }: Pick<BlogFailure, "code" | "error">) {
  return Response.json({ code, error }, { status: statusByCode[code] ?? 400, headers: noStore });
}

export async function GET() {
  const owner = await resolveBlogOwner();
  if (!owner.ok) return reject(owner);
  try {
    const assets = await listRecentAssets({ owner: owner.value });
    return Response.json({ assets }, { headers: noStore });
  } catch (error) {
    console.error("画像の一覧を読めませんでした", describeError({ error }));
    return reject({ code: "unavailable", error: "画像の一覧を読み込めませんでした" });
  }
}

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") !== "same-origin") {
    return reject({ code: "forbidden", error: "このサイトのページからだけ送信できます" });
  }
  const owner = await resolveBlogOwner();
  if (!owner.ok) return reject(owner);

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return reject({ code: "invalid", error: "画像ファイルを選んでください" });
  }
  const uploaded = await uploadAsset({ actor: owner.value, file });
  if (!uploaded.ok) return reject(uploaded);
  return Response.json({ asset: uploaded.value }, { status: 201, headers: noStore });
}
