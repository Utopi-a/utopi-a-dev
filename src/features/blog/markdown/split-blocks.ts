import { getSource, parseMarkdown } from "@/features/blog/markdown/parse-markdown";
import type { MarkdownBlock } from "@/features/blog/markdown/render-markdown";

/**
 * link と脚注の定義も番号を持つ。差分から定義の変更が漏れないようにするためで、
 * その場に描画されないので、同じ番号の data-block を持つ要素は無い。
 */
export function splitBlocks({ body }: { body: string }): MarkdownBlock[] {
  return parseMarkdown({ body }).children.map((node, index) => ({
    index,
    source: getSource({ node, body }),
  }));
}
