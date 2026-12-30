import type { Nodes } from "mdast";
import { parseMarkdown } from "@/features/blog/markdown/parse-markdown";

/**
 * 一覧の書き出し・検索・説明文に使う、記法を除いた 1 行の文字列。
 * 文の一部になるインラインコードと行内の数式は、記号を外して残す。
 * コードブロック、別行の数式、商品、画像、脚注、生の HTML のタグは除く。
 */
export function toPlainText({ body }: { body: string }): string {
  return collectText(parseMarkdown({ body })).replace(/\s+/g, " ").trim();
}

function collectText(node: Nodes): string {
  switch (node.type) {
    case "text":
    case "inlineCode":
    case "inlineMath":
      return node.value;
    case "break":
      return "\n";
    case "footnoteDefinition":
      return "";
    default: {
      if (!("children" in node)) return "";
      const isInline =
        node.type === "paragraph" ||
        node.type === "heading" ||
        node.type === "tableCell" ||
        node.type === "emphasis" ||
        node.type === "strong" ||
        node.type === "delete" ||
        node.type === "link" ||
        node.type === "linkReference";
      return (node.children as Nodes[]).map(collectText).join(isInline ? "" : "\n");
    }
  }
}
