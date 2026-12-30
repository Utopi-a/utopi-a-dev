import type { FootnoteDefinition, Nodes, Root } from "mdast";
import type { CheckIssue } from "@/features/blog/markdown/check-post";
import { MAX_DEPTH } from "./parse-markdown";

type MissingReference = { label: string; line: number };

/**
 * 本文の文字の中から `[^名前]` を探す。改行は行番号を数えるため、`\[` のような
 * 逃がした文字と、構文木で位置を失うことがある URL は読み飛ばすために含める。
 */
const TOKENS = /\r\n?|\n|\\[^\r\n]|https?:\/\/\S*|\[\^((?:\\[^\s]|[^[\]\\\s]){1,999})\]/g;

/** 定義の無い脚注は構文木では普通の文字になるので、文字の部分だけを原文で調べる。 */
export function checkFootnotes({ body, tree }: { body: string; tree: Root }): CheckIssue[] {
  const definitions = new Map<string, FootnoteDefinition>();
  const missing = new Map<string, MissingReference>();
  /** どの定義の中から参照しているか。定義の外は null */
  const references = new Map<FootnoteDefinition | null, Set<string>>();
  const issues: CheckIssue[] = [];

  const addReference = (owner: FootnoteDefinition | null, identifier: string) => {
    const identifiers = references.get(owner);
    if (identifiers) identifiers.add(identifier);
    else references.set(owner, new Set([identifier]));
  };

  const walk = (node: Nodes, owner: FootnoteDefinition | null, depth: number) => {
    if (node.type === "footnoteReference") {
      addReference(owner, node.identifier);
      return;
    }
    if (!("children" in node)) return;
    if (node.type === "footnoteDefinition") {
      const first = definitions.get(node.identifier);
      if (first) {
        issues.push({
          level: "warning",
          code: "duplicate-footnote",
          message: `脚注「[^${node.label}]」の定義が重複しています。${first.position?.start.line} 行目の定義だけが表示されます`,
          line: node.position?.start.line,
        });
      } else {
        definitions.set(node.identifier, node);
      }
    }
    const nextOwner = node.type === "footnoteDefinition" ? node : owner;
    if (depth < MAX_DEPTH) {
      for (const { label, line } of findTextReferences({ node, body })) {
        const identifier = toIdentifier(label);
        addReference(nextOwner, identifier);
        if (!missing.has(identifier)) missing.set(identifier, { label, line });
      }
    }
    for (const child of node.children) walk(child, nextOwner, depth + 1);
  };
  walk(tree, null, 0);

  for (const [identifier, { label, line }] of missing) {
    if (definitions.has(identifier)) continue;
    issues.push({
      level: "warning",
      code: "missing-footnote",
      message: `脚注「[^${label}]」の定義がありません`,
      line,
    });
  }

  // Set は反復中に足した値もたどるので、表示される脚注の中からの参照まで行き着く
  const displayed = new Set(references.get(null));
  for (const identifier of displayed) {
    const definition = definitions.get(identifier);
    if (!definition) continue;
    for (const nested of references.get(definition) ?? []) displayed.add(nested);
  }
  for (const [identifier, { label, position }] of definitions) {
    if (displayed.has(identifier)) continue;
    issues.push({
      level: "warning",
      code: "unused-footnote",
      message: `脚注「[^${label}]」は本文から参照されていないため表示されません`,
      line: position?.start.line,
    });
  }
  return issues;
}

/**
 * 短文では改行の変換が文字の node から位置を消すため、親の範囲から
 * コードやリンクなど位置を持つ子を除いた残りを文字とみなす。
 */
function findTextReferences({ node, body }: { node: Nodes; body: string }): MissingReference[] {
  switch (node.type) {
    case "paragraph":
    case "heading":
    case "tableCell":
    case "emphasis":
    case "strong":
    case "delete":
      break;
    default:
      return [];
  }
  if (!node.position) return [];
  const found: MissingReference[] = [];
  const scan = (start: { offset?: number; line: number }, end: { offset?: number }) => {
    let { line } = start;
    for (const [token, label] of body.slice(start.offset, end.offset).matchAll(TOKENS)) {
      if (label !== undefined) found.push({ label, line });
      else if (/^[\r\n]/.test(token)) line += 1;
    }
  };
  let start = node.position.start;
  for (const child of node.children) {
    if (child.type === "text" || !child.position) continue;
    scan(start, child.position.start);
    start = child.position.end;
  }
  scan(start, node.position.end);
  return found;
}

/** micromark が脚注の名前を照合するときと同じ揃え方。 */
function toIdentifier(label: string) {
  return label.toLowerCase().toUpperCase().toLowerCase();
}
