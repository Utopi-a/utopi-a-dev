import { listPublicPosts } from "@/features/blog/public-posts/public-posts";
import { buildBlogFeed } from "@/features/blog/public-view/build-blog-feed";

// ビルド中に DB を読まないよう、要求ごとに作る
export const dynamic = "force-dynamic";
// force-dynamic は読み取りの cache も止めるので、記事一覧の cache を使う指定に戻す
export const fetchCache = "default-cache";

export async function GET() {
  try {
    return new Response(buildBlogFeed({ posts: await listPublicPosts() }), {
      headers: {
        "Content-Type": "application/rss+xml; charset=utf-8",
        "Cache-Control": "public, max-age=0, s-maxage=300",
      },
    });
  } catch {
    // Drizzle のエラーは SQL の引数を持つので、中身はログに出さない
    console.error("[blog] failed to build the feed");
    return new Response("Unavailable", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}
