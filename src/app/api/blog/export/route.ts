import { describeError } from "@/features/blog/describe-error";
import { buildAttachmentHeader } from "@/features/blog/export/build-attachment-header";
import { exportBlog, findDraftForExport } from "@/features/blog/export/export-blog";
import { toMarkdownFile } from "@/features/blog/export/to-markdown-file";
import { resolveBlogOwner } from "@/features/blog/owner/resolve-blog-owner";
import { blogIdSchema } from "@/features/blog/schema";

export const runtime = "nodejs";

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const owner = await resolveBlogOwner();
  if (!owner.ok) {
    return Response.json(
      { code: owner.code, error: owner.error },
      { status: owner.code === "unauthenticated" ? 401 : 403, headers: noStore },
    );
  }
  const postId = new URL(request.url).searchParams.get("post");
  try {
    if (postId === null) {
      const exportedAt = new Date().toISOString();
      const name = `utopi-a-blog-${exportedAt.slice(0, 10)}`;
      const blog = await exportBlog({ owner: owner.value });
      return new Response(JSON.stringify({ exportedAt, ...blog }, null, 2), {
        headers: {
          ...noStore,
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": buildAttachmentHeader({
            name,
            asciiName: name,
            extension: "json",
          }),
        },
      });
    }
    const post = blogIdSchema.safeParse(postId).success
      ? await findDraftForExport({ owner: owner.value, postId })
      : null;
    if (!post) {
      return Response.json(
        { code: "not-found", error: "記事が見つかりません" },
        { status: 404, headers: noStore },
      );
    }
    return new Response(toMarkdownFile(post), {
      headers: {
        ...noStore,
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": buildAttachmentHeader({
          name: post.title || post.slug,
          asciiName: post.id,
          extension: "md",
        }),
      },
    });
  } catch (error) {
    console.error("ブログを書き出せませんでした", describeError({ error }));
    return Response.json(
      { code: "unavailable", error: "書き出せませんでした。時間をおいてやり直してください。" },
      { status: 503, headers: noStore },
    );
  }
}
