import type { BlogContent, BlogPostKind } from "@/features/blog/model";

/** 端末の CLI が読み書きする原稿ファイルと同じ形。値を JSON で書くので、YAML としてもそのまま読める。 */
export function toMarkdownFile({
  id,
  revision,
  kind,
  title,
  excerpt,
  tags,
  body,
}: BlogContent & { id: string; revision: number; kind: BlogPostKind }) {
  const frontMatter = Object.entries({ id, revision, kind, title, excerpt, tags })
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join("\n");
  return `---\n${frontMatter}\n---\n\n${body}`;
}
