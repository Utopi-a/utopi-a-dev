import type { Element, ElementContent, Properties, Root } from "hast";
import { toString as toText } from "hast-util-to-string";
import type { BlockContent, Code, Heading, Html, Root as MdastRoot, Nodes, Paragraph } from "mdast";
import rehypeSanitize, { defaultSchema, type Options as Schema } from "rehype-sanitize";
import remarkBreaks from "remark-breaks";
import remarkRehype, { type Options as RemarkRehypeOptions } from "remark-rehype";
import { unified } from "unified";
import { SKIP, visit } from "unist-util-visit";
import { describeMerchant } from "@/features/blog/embeds/merchant";
import {
  findImageAssetId,
  findLinkedAssetId,
  normalizeImageUrl,
  normalizeLinkUrl,
} from "@/features/blog/markdown/media-url";
import { type ProductNode, parseMarkdown } from "@/features/blog/markdown/parse-markdown";
import type { TocItem } from "@/features/blog/markdown/render-markdown";
import type { BlogPostKind } from "@/features/blog/model";

export type Reference = { id: string; line?: number };

export type MarkdownTree = {
  /** 原稿の記法を点検するための、HTML にする前の木 */
  source: MdastRoot;
  tree: Root;
  toc: TocItem[];
  images: (Reference & { alt: string })[];
  linkedImages: Reference[];
  products: Reference[];
  externalImages: { alt: string; line?: number }[];
  rejectedUrls: { type: "link" | "image"; url: string; line?: number }[];
  brokenAnchors: { href: string; line?: number }[];
};

export const PRODUCT_TAG = "blog-product";

const schema: Schema = {
  ancestors: defaultSchema.ancestors,
  tagNames: [
    ..."a blockquote br code del div em figcaption figure h2 h3 h4 h5 h6 hr img input li".split(
      " ",
    ),
    ..."ol p pre section span strong sup table tbody td th thead tr ul".split(" "),
    PRODUCT_TAG,
  ],
  attributes: {
    "*": ["dataBlock", "id", "title"],
    a: [
      "href",
      "dataFootnoteRef",
      "dataFootnoteBackref",
      "ariaDescribedBy",
      "ariaLabel",
      ["dataCard", "card", "ad"],
      ["className", "blog-anchor"],
    ],
    code: [["className", /^language-./, "math-inline", "math-display"]],
    div: [["className", "blog-figures", "blog-math"]],
    img: ["src", "alt"],
    input: ["checked", "ariaLabel", ["type", "checkbox"], ["disabled", true]],
    li: [["className", "task-list-item"]],
    ol: ["start"],
    p: [["className", "blog-raw-html"]],
    section: ["dataFootnotes"],
    span: [["className", "blog-missing-image"]],
    td: ["align"],
    th: ["align"],
    ul: [["className", "contains-task-list"]],
    [PRODUCT_TAG]: ["dataProductId"],
  },
  required: { input: { type: "checkbox", disabled: true } },
  // 省くと既定の `user-content-` が id だけに付き、目次と脚注のリンクが切れる
  clobber: [],
  protocols: { href: ["http", "https", "mailto"], src: ["https"] },
};

const handlers: RemarkRehypeOptions["handlers"] = {
  root(state, node: MdastRoot) {
    const children = node.children.flatMap((child, index) => {
      const result: ElementContent | ElementContent[] | undefined = state.one(child, node);
      const elements = result ? [result].flat() : [];
      for (const element of elements) {
        if (element.type === "element") element.properties.dataBlock = index;
      }
      return elements;
    });
    // 型は要素だけを想定しているが、根には根を返す必要がある
    return { type: "root", children } as unknown as Element;
  },
  html(state, node: Html, parent: Nodes | undefined) {
    const text = { type: "text" as const, value: node.value };
    if (parent?.type === "paragraph" || !isBlockParent(parent)) return text;
    const result = h("p", { className: ["blog-raw-html"] }, [text]);
    state.patch(node, result);
    return result;
  },
  heading(state, node: Heading) {
    const result = h(`h${Math.max(node.depth, 2)}`, {}, state.all(node));
    state.patch(node, result);
    return result;
  },
  paragraph(state, node: Paragraph) {
    const children: ElementContent[] = state.all(node);
    const result = toFigures(children) ?? h("p", {}, children);
    state.patch(node, result);
    return result;
  },
  code(state, node: Code) {
    if (node.lang === "math") return state.one({ ...node, type: "math" }, undefined);
    const language = node.lang?.split(/\s/)[0];
    const properties = language ? { className: [`language-${language}`] } : {};
    const code = h("code", properties, [
      { type: "text", value: node.value ? `${node.value}\n` : "" },
    ]);
    const result = h("pre", {}, [code]);
    state.patch(node, result);
    return result;
  },
  math(state, node: Nodes & { value: string }) {
    const properties = { className: ["language-math", "math-display"] };
    const code = h("code", properties, [{ type: "text", value: node.value }]);
    const result = h("div", { className: ["blog-math"] }, [code]);
    state.patch(node, result);
    return result;
  },
  inlineMath(_state, node: Nodes & { value: string }) {
    const properties = { className: ["language-math", "math-inline"] };
    return h("code", properties, [{ type: "text", value: node.value }]);
  },
  blogProduct(state, node: ProductNode) {
    const result = h(PRODUCT_TAG, { dataProductId: node.productId }, []);
    state.patch(node, result);
    return result;
  },
};

/**
 * 描画、参照の抽出、点検の元になる HTML の木。
 * 公開する画像と商品を実際に描画するものと一致させるため、どの処理もこの木から読む。
 */
export function buildTree({
  kind,
  body,
  idPrefix = "",
}: {
  kind: BlogPostKind;
  body: string;
  idPrefix?: string;
}): MarkdownTree {
  // 見出しの id は記号を含まないので、`:` を入れておけば脚注と重ならない
  const footnotePrefix = `${idPrefix}note:`;
  const processor = unified().use(remarkRehype, {
    handlers,
    clobberPrefix: footnotePrefix,
    footnoteLabel: "脚注",
    footnoteLabelProperties: {},
    // 異体字セレクタが無いと iOS で絵文字になる
    footnoteBackContent: (_, repeat) => (repeat > 1 ? `↩\ufe0e${repeat}` : "↩\ufe0e"),
    footnoteBackLabel: (index, repeat) =>
      `本文の脚注 ${index + 1}${repeat > 1 ? ` の ${repeat} か所目` : ""} へ戻る`,
  });
  const mdast = parseMarkdown({ body });
  if (kind === "short") remarkBreaks()(mdast);
  const hast = processor.runSync(mdast) as Root;
  const rejectedUrls = restrictUrls({ tree: hast, idPrefix });
  const { toc, ids } = labelHeadings({ tree: hast, idPrefix, footnotePrefix });
  labelCheckboxes(hast);
  const tree = unified().use(rehypeSanitize, schema).runSync(hast) as Root;
  return { source: mdast, tree, toc, rejectedUrls, ...collectReferences({ tree, ids }) };
}

function h(tagName: string, properties: Properties, children: ElementContent[]): Element {
  return { type: "element", tagName, properties, children };
}

function isBlockParent(
  node: Nodes | undefined,
): node is Extract<Nodes, { children: BlockContent[] }> {
  return (
    node?.type === "root" ||
    node?.type === "blockquote" ||
    node?.type === "listItem" ||
    node?.type === "footnoteDefinition"
  );
}

/** figure は p の中に置けないので、画像だけの段落に限って段落ごと置き換える。 */
function toFigures(children: ElementContent[]): Element | null {
  const media = children.filter(
    (child) =>
      !(child.type === "text" && !child.value.trim()) &&
      !(child.type === "element" && child.tagName === "br"),
  );
  let hasTitle = false;
  const figures: ElementContent[] = [];
  for (const item of media) {
    const image = findOnlyImage(item);
    if (!image) return null;
    const { title } = image.properties;
    if (typeof title !== "string" || !title) {
      figures.push(h("p", {}, [item]));
      continue;
    }
    hasTitle = true;
    delete image.properties.title;
    figures.push(h("figure", {}, [item, h("figcaption", {}, [{ type: "text", value: title }])]));
  }
  if (!hasTitle) return null;
  const [first] = figures;
  return figures.length === 1 && first.type === "element"
    ? first
    : h("div", { className: ["blog-figures"] }, figures);
}

function findOnlyImage(node: ElementContent): Element | null {
  if (node.type !== "element") return null;
  if (node.tagName === "img") return node;
  return node.tagName === "a" && node.children.length === 1
    ? findOnlyImage(node.children[0])
    : null;
}

function restrictUrls({ tree, idPrefix }: { tree: Root; idPrefix: string }) {
  const rejected: MarkdownTree["rejectedUrls"] = [];
  visit(tree, "element", (node) => {
    const { properties } = node;
    const line = node.position?.start.line;
    if (node.tagName === "a" && !isFootnoteLink(node)) {
      const url = String(properties.href ?? "");
      const href = normalizeLinkUrl(url);
      if (href === null) {
        rejected.push({ type: "link", url, line });
        delete properties.href;
      } else {
        properties.href = /^#./.test(href) ? `#${idPrefix}${href.slice(1)}` : href;
      }
    }
    if (node.tagName === "img") {
      const url = String(properties.src ?? "");
      const src = normalizeImageUrl(url);
      if (src === null) {
        rejected.push({ type: "image", url, line });
        const value = describeMissingImage({ alt: String(properties.alt ?? "") });
        node.tagName = "span";
        node.properties = { className: ["blog-missing-image"] };
        node.children = [{ type: "text", value }];
      } else {
        properties.src = src;
      }
    }
  });
  return rejected;
}

export function describeMissingImage({ alt }: { alt: string }) {
  return alt ? `画像が見つかりません: ${alt}` : "画像が見つかりません";
}

function isFootnoteLink({ properties }: Element) {
  return properties.dataFootnoteRef !== undefined || properties.dataFootnoteBackref !== undefined;
}

function labelHeadings({
  tree,
  idPrefix,
  footnotePrefix,
}: {
  tree: Root;
  idPrefix: string;
  footnotePrefix: string;
}) {
  const toc: TocItem[] = [];
  const ids = new Set<string>();
  const nextSuffix = new Map<string, number>();
  const footnoteLabelId = `${footnotePrefix}label`;
  visit(tree, "element", (node, _index, parent) => {
    const { properties } = node;
    if (properties.dataFootnoteRef !== undefined) properties.ariaDescribedBy = [footnoteLabelId];
    if (properties.id === "footnote-label") {
      properties.id = footnoteLabelId;
      return;
    }
    if (typeof properties.id === "string") ids.add(properties.id);
    if (!/^h[2-6]$/.test(node.tagName)) return;

    // 目次と見出しの ID に広告の計測用 URL を残さない
    visit(node, "element", (link) => {
      const href = link.properties.href;
      if (link.tagName !== "a" || typeof href !== "string" || !/^https?:\/\//i.test(toText(link)))
        return;
      const merchant = describeMerchant({ href });
      if (merchant?.affiliate) link.children = [{ type: "text", value: merchant.name }];
    });
    const text = toText(node).replace(/\s+/g, " ").trim();
    const slug = idPrefix + (toSlug(text) || "section");
    let id = slug;
    let suffix = nextSuffix.get(slug) ?? 0;
    while (ids.has(id)) {
      suffix += 1;
      id = `${slug}-${suffix}`;
    }
    nextSuffix.set(slug, suffix);
    ids.add(id);
    properties.id = id;
    const depth = Number(node.tagName[1]);
    if (parent?.type === "root" && text && (depth === 2 || depth === 3)) {
      toc.push({ id, text, depth });
    }
    node.children.push(
      h("a", { href: `#${id}`, ariaLabel: "この見出しへのリンク", className: ["blog-anchor"] }, []),
    );
    return SKIP;
  });
  return { toc, ids };
}

/** GitHub と同じ作り方。日本語はそのまま残し、記号を除いて空白を `-` にする。 */
function toSlug(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\s-]/gu, "")
    .trim()
    .replace(/\s/g, "-");
}

function labelCheckboxes(tree: Root) {
  visit(tree, "element", (node, _index, parent) => {
    if (node.tagName !== "input" || parent?.type !== "element") return;
    const label = parent.children
      .filter((child) => !(child.type === "element" && /^[uo]l$/.test(child.tagName)))
      .map((child) => toText(child))
      .join("")
      .trim();
    node.properties.ariaLabel = label || "項目";
  });
}

function collectReferences({ tree, ids }: { tree: Root; ids: ReadonlySet<string> }) {
  const images: MarkdownTree["images"] = [];
  const linkedImages: MarkdownTree["linkedImages"] = [];
  const products: MarkdownTree["products"] = [];
  const externalImages: MarkdownTree["externalImages"] = [];
  const brokenAnchors: MarkdownTree["brokenAnchors"] = [];
  visit(tree, "element", (node) => {
    const { href, src, alt, dataProductId } = node.properties;
    const line = node.position?.start.line;
    if (typeof dataProductId === "string") products.push({ id: dataProductId, line });
    if (typeof src === "string") {
      const id = findImageAssetId(src);
      const image = { alt: String(alt ?? ""), line };
      if (id) images.push({ ...image, id });
      else externalImages.push(image);
    }
    if (typeof href !== "string" || isFootnoteLink(node)) return;
    const id = findLinkedAssetId(href);
    if (id) linkedImages.push({ id, line });
    if (/^#./.test(href) && !ids.has(decodeFragment(href.slice(1)))) {
      brokenAnchors.push({ href: decodeFragment(href), line });
    }
  });
  return { images, linkedImages, products, externalImages, brokenAnchors };
}

function decodeFragment(fragment: string) {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}
