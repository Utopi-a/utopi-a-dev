import { listExternalPosts } from "@/features/blog/external-posts/external-posts";
import type { ExternalPost, PublicPostSummary } from "@/features/blog/model";
import { listPublicPosts, searchPublicPosts } from "@/features/blog/public-posts/public-posts";

const PAGE_SIZE = 20;

export type BlogEntry =
  | { type: "own"; publishedAt: string; post: PublicPostSummary }
  | { type: "external"; publishedAt: string; post: ExternalPost };

export type BlogFilter = { query: string; tag: string; page: number };

type SearchParams = Record<string, string | string[] | undefined>;

function firstValue({ value }: { value: string | string[] | undefined }) {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

export function parseBlogFilter({ searchParams }: { searchParams: SearchParams }): BlogFilter {
  const page = firstValue({ value: searchParams.page });
  return {
    query: firstValue({ value: searchParams.q }).slice(0, 100),
    tag: firstValue({ value: searchParams.tag }).slice(0, 40),
    page: /^[1-9]\d{0,5}$/.test(page) ? Number(page) : 1,
  };
}

export function buildBlogHref({ query = "", tag = "", page = 1 }: Partial<BlogFilter>) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (tag) params.set("tag", tag);
  if (page > 1) params.set("page", String(page));
  return params.size > 0 ? `/blog?${params}` : "/blog";
}

function normalize({ text }: { text: string }) {
  return text.normalize("NFKC").toLowerCase();
}

async function loadOwnPosts({ query }: { query: string }) {
  try {
    return query ? await searchPublicPosts({ query }) : await listPublicPosts();
  } catch {
    // Drizzle のエラーは SQL の引数を持つので、中身はログに出さない
    console.error("[blog] failed to list public posts");
    return null;
  }
}

export async function listBlogEntries({ query, tag, page }: BlogFilter) {
  const [ownPosts, externalPosts] = await Promise.all([
    loadOwnPosts({ query }),
    // 外部の記事にはタグが無い
    tag ? [] : listExternalPosts(),
  ]);
  const own = (ownPosts ?? []).filter((post) => !tag || post.tags.includes(tag));
  const external = externalPosts.filter((post) =>
    normalize({ text: post.title }).includes(normalize({ text: query })),
  );
  const entries: BlogEntry[] = [
    ...own.map((post) => ({ type: "own" as const, publishedAt: post.publishedAt, post })),
    ...external.map((post) => ({ type: "external" as const, publishedAt: post.publishedAt, post })),
  ].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));

  const pageCount = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  return {
    entries: entries.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    page: currentPage,
    pageCount,
    /** 自分の記事を読めなかった。記事が無いこととは区別して伝える */
    ownPostsFailed: ownPosts === null,
  };
}
