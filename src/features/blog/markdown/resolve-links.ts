import type { Element, ElementContent, Root } from "hast";
import { toString as toText } from "hast-util-to-string";
import type { ReactNode } from "react";
import { SKIP, visit } from "unist-util-visit";
import { findImageAssetId, isCardUrl } from "@/features/blog/markdown/media-url";
import type { CardDirective } from "@/features/blog/markdown/parse-markdown";
import type { BlogPostKind } from "@/features/blog/model";

export type BodyLink = {
  /** http か https の絶対 URL */
  href: string;
  /** `[名前](URL)` の名前。URL をそのまま書いたリンクには無い */
  label?: string;
  imageId?: string;
  /** 広告のリンクタイトルに書かれた、計測を通さない商品ページの候補 */
  productPage?: string;
  /** `::card[名前](URL)` か `::ad[名前](URL)` で書かれている */
  card?: CardDirective;
  /** 前後に文章が無く、カードや埋め込みに置き換えてよい */
  isStandalone: boolean;
};

export type LinkResult =
  /** isStandalone のときだけ返せる。content が null なら何も出さない */
  | { type: "embed"; content: ReactNode }
  | { type: "link"; rel: string[] }
  /** 文章は残してリンクだけを外す。URL が文字として見えているリンクは name に置き換える */
  | { type: "unlink"; name: string; note: string };

/** null を返したリンクは変えない。 */
export type ResolveLink = (link: BodyLink) => LinkResult | null;

export const EMBED_TAG = "blog-embed";

const BARE_URL = /^<?https?:\/\//i;

/**
 * sanitize 済みの木のリンクを、resolveLink の結果で書き換える。
 * 広告の表記を本文より先に決められるよう、React の描画を待たずにすべてのリンクを調べ終える。
 * 戻り値は、木に置いた EMBED_TAG の data-embed が指す中身。
 */
export function resolveLinks({
  tree,
  body,
  kind,
  resolveLink,
}: {
  tree: Root;
  body: string;
  kind: BlogPostKind;
  resolveLink: ResolveLink;
}): ReactNode[] {
  const embeds: ReactNode[] = [];

  function toEmbed(link: BodyLink | null): ElementContent[] | null {
    const result = link && resolveLink(link);
    if (result?.type !== "embed") return null;
    if (result.content === null) return [];
    embeds.push(result.content);
    const properties = { dataEmbed: embeds.length - 1 };
    return [{ type: "element", tagName: EMBED_TAG, properties, children: [] }];
  }

  tree.children = tree.children.flatMap((block) => {
    if (block.type !== "element" || block.tagName !== "p") return [block];
    const lines = splitLines(block.children);
    const links = lines.map((line) => {
      const link = findStandaloneLink({ line, body });
      // 名前付きのリンクは、段落に 1 つだけのときに限る
      return lines.length === 1 || link?.label === undefined ? link : null;
    });
    // 記事の改行は段落を分けないので、文章が混ざれば変えない
    if (kind === "article" && links.includes(null)) return [block];

    const { dataBlock } = block.properties;
    const parts: ElementContent[] = [];
    let text: ElementContent[] = [];
    let hasEmbed = false;
    const flushText = () => {
      if (text.length > 0) parts.push({ ...block, properties: {}, children: text });
      text = [];
    };
    for (const [index, line] of lines.entries()) {
      const embed = toEmbed(links[index]);
      if (embed) {
        hasEmbed = true;
        flushText();
        parts.push(...embed);
      } else {
        const lineBreak: ElementContent = {
          type: "element",
          tagName: "br",
          properties: {},
          children: [],
        };
        text.push(...(text.length > 0 ? [lineBreak] : []), ...line);
      }
    }
    if (!hasEmbed) return [block];
    flushText();
    const [first] = parts;
    if (parts.length === 1 && first.type === "element") {
      first.properties.dataBlock = dataBlock;
      return [first];
    }
    // data-block は 1 段落に 1 つ
    const properties = { className: ["blog-embeds"], dataBlock };
    return parts.length > 0
      ? [{ type: "element", tagName: "div", properties, children: parts }]
      : [];
  });

  visit(tree, "element", (node, index, parent) => {
    const link = toBodyLink({ node, body, isStandalone: false });
    const result = link && resolveLink(link);
    if (!result) return;
    if (result.type === "link") node.properties.rel = result.rel;
    if (result.type === "unlink" && parent && index !== undefined) {
      const children: ElementContent[] = BARE_URL.test(toText(node))
        ? [{ type: "text", value: result.name }]
        : node.children;
      parent.children.splice(index, 1, ...children, { type: "text", value: result.note });
      return [SKIP, index + children.length + 1];
    }
  });
  return embeds;
}

function splitLines(children: ElementContent[]): ElementContent[][] {
  const lines: ElementContent[][] = [[]];
  let isLineStart = true;
  for (const child of children) {
    const isBlank = child.type === "text" && !child.value.trim();
    const isBreak = child.type === "element" && child.tagName === "br";
    if (isBreak || (isBlank && child.value.includes("\n"))) {
      // <br> の直後の改行は、同じ 1 つの改行を表す
      if (!isLineStart) lines.push([]);
      isLineStart = true;
    } else {
      lines[lines.length - 1].push(child);
      isLineStart = false;
    }
  }
  return lines.filter((line) => line.length > 0);
}

function findStandaloneLink({
  line,
  body,
}: {
  line: ElementContent[];
  body: string;
}): BodyLink | null {
  const nodes = line.filter((node) => !(node.type === "text" && !node.value.trim()));
  const [node] = nodes;
  // 位置が無いリンクは `https\://` のように逃がした文字から作られていて、原稿に URL が無い
  if (nodes.length !== 1 || node.type !== "element" || !node.position) return null;
  const link = toBodyLink({ node, body, isStandalone: true });
  if (!link || !isCardUrl(link.href)) return null;
  const [image] = node.children;
  if (
    link.card &&
    node.children.length === 1 &&
    image?.type === "element" &&
    image.tagName === "img"
  ) {
    const id = findImageAssetId(String(image.properties.src));
    if (id) return { ...link, imageId: id, label: String(image.properties.alt ?? "") };
  }
  // 通常のリンクでは装飾や画像を残す
  const isPlain = node.children.every(({ type }) => type === "text");
  return isPlain || link.card ? link : null;
}

function toBodyLink({
  node,
  body,
  isStandalone,
}: {
  node: Element;
  body: string;
  isStandalone: boolean;
}): BodyLink | null {
  const { href, dataCard } = node.properties;
  if (node.tagName !== "a" || typeof href !== "string" || !/^https?:/.test(href)) return null;
  const text = toText(node);
  const { start, end } = node.position ?? {};
  const source = start && end ? body.slice(start.offset, end.offset) : text;
  return {
    href,
    label: BARE_URL.test(source) ? undefined : text,
    productPage:
      dataCard === "ad" && typeof node.properties.title === "string"
        ? node.properties.title
        : undefined,
    card: dataCard as CardDirective | undefined,
    isStandalone,
  };
}
