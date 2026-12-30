import type { Nodes, Root } from "mdast";
import { visit } from "unist-util-visit";
import { buildTree } from "@/features/blog/markdown/build-tree";
import { checkFootnotes } from "@/features/blog/markdown/check-footnotes";
import { getSource } from "@/features/blog/markdown/parse-markdown";
import type { BlogContent, BlogPostKind } from "@/features/blog/model";

export type CheckIssue = {
  /** error が 1 つでもあれば公開できない */
  level: "error" | "warning";
  code: string;
  message: string;
  line?: number;
};

export function checkPost({
  kind,
  content: { title, body },
  knownAssetIds,
  knownProductIds,
}: {
  kind: BlogPostKind;
  content: BlogContent;
  /** 登録済みの ID。本文が参照していてここに無いものを error にする */
  knownAssetIds: ReadonlySet<string>;
  knownProductIds: ReadonlySet<string>;
}): CheckIssue[] {
  const issues: CheckIssue[] = [];
  if (kind === "article" && !title.trim()) {
    issues.push({ level: "error", code: "empty-title", message: "題名がありません" });
  }
  if (!body.trim()) {
    issues.push({ level: "error", code: "empty-body", message: "本文がありません" });
    return issues;
  }

  const result = buildTree({ kind, body });
  const bodyIssues = [
    ...checkSource({ body, tree: result.source }),
    ...checkFootnotes({ body, tree: result.source }),
  ];
  for (const { id, line } of [...result.images, ...result.linkedImages]) {
    if (knownAssetIds.has(id)) continue;
    const message = `画像「${id}」は登録されていません`;
    bodyIssues.push({ level: "error", code: "unknown-image", message, line });
  }
  for (const { id, line } of result.products) {
    if (knownProductIds.has(id)) continue;
    const message = `商品「${id}」は登録されていません`;
    bodyIssues.push({ level: "error", code: "unknown-product", message, line });
  }
  for (const { type, url, line } of result.rejectedUrls) {
    const message =
      type === "link"
        ? `リンク先「${url}」は公開できません。http、https、mailto、サイト内の path、# を使ってください`
        : `画像「${url}」は表示できません。アップロードした画像か https の URL を使ってください`;
    bodyIssues.push({ level: "error", code: `unsafe-${type}`, message, line });
  }
  for (const { alt, line } of [...result.images, ...result.externalImages]) {
    if (alt.trim()) continue;
    const message = "画像の代替テキストがありません";
    bodyIssues.push({ level: "warning", code: "empty-alt", message, line });
  }
  for (const { href, line } of result.brokenAnchors) {
    const message = `「${href}」の飛び先がありません`;
    bodyIssues.push({ level: "warning", code: "broken-anchor", message, line });
  }

  const unique = new Map(bodyIssues.map((issue) => [JSON.stringify(issue), issue]));
  issues.push(...[...unique.values()].sort((a, b) => (a.line ?? 0) - (b.line ?? 0)));
  return issues;
}

function checkSource({ body, tree }: { body: string; tree: Root }): CheckIssue[] {
  const issues: CheckIssue[] = [];
  let previousDepth = 1;
  visit(tree, (node: Nodes) => {
    const line = node.position?.start.line;
    switch (node.type) {
      case "html":
        issues.push({
          level: "warning",
          code: "raw-html",
          message: "HTML はタグのまま文字として表示されます",
          line,
        });
        break;
      case "code":
        if (node.lang) break;
        issues.push({
          level: "warning",
          code: "code-without-language",
          message: "コードの言語が指定されていません",
          line,
        });
        break;
      case "heading": {
        if (node.depth === 1) {
          issues.push({
            level: "warning",
            code: "h1",
            message: "本文の「#」は、題名と重ならないよう「##」として表示されます",
            line,
          });
        }
        const depth = Math.max(node.depth, 2);
        if (depth > previousDepth + 1) {
          issues.push({
            level: "warning",
            code: "skipped-heading",
            message: `見出しの段が h${previousDepth} から h${depth} へ飛んでいます`,
            line,
          });
        }
        previousDepth = depth;
        break;
      }
      case "paragraph": {
        const isCard = node.children[0]?.data?.hProperties?.dataCard !== undefined;
        for (const [index, source] of getSource({ node, body }).split("\n").entries()) {
          if (/^\s*::(?:card|ad)\[/.test(source) && !isCard) {
            issues.push({
              level: "error",
              code: "invalid-card",
              message:
                "カードとして表示されません。引用やリストの外に置き、前後を空行で区切り、::card[名前](https://…) の形で書いてください",
              line: line === undefined ? undefined : line + index,
            });
          }
          if (!/^\s*::product\[[^\]]*\]\s*$/.test(source)) continue;
          issues.push({
            level: "error",
            code: "invalid-product",
            message:
              "商品として表示されません。前後を空行で区切り、ID は半角の小文字、数字、- で書いてください",
            line: line === undefined ? undefined : line + index,
          });
        }
        break;
      }
    }
  });
  return issues;
}
