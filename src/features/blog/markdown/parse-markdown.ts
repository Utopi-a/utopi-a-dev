import type { Nodes, Paragraph, Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { type Processor, unified } from "unified";
import { neutralizeExcessMarkers } from "@/features/blog/markdown/neutralize-excess-markers";

/** 1 段落が `::product[id]` だけのとき、その段落と置き換わる。 */
export type ProductNode = {
  type: "blogProduct";
  productId: string;
  position?: Paragraph["position"];
};

declare module "mdast" {
  interface RootContentMap {
    blogProduct: ProductNode;
  }
  interface BlockContentMap {
    blogProduct: ProductNode;
  }
}

/** 入れ子を再帰でたどる後段の処理が、stack を使い切らない深さ。 */
const MAX_DEPTH = 100;

const processor = unified()
  .use(remarkParse)
  // 「10~20 度、30~40 度」のような範囲の表記を打ち消し線にしない
  .use(remarkGfm, { singleTilde: false })
  .use(remarkMath)
  .use(keepDollarPricesAsText)
  .freeze();

/**
 * 描画、参照の抽出、点検、段落の分割が共に使う構文木。
 * browser でも動かすので、HTML への変換に使う依存をここに入れない。
 */
export function parseMarkdown({ body }: { body: string }): Root {
  const { source, restore } = neutralizeExcessMarkers({ body });
  const tree = processor.parse(source);
  const pending: { node: Nodes; depth: number }[] = [{ node: tree, depth: 0 }];
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    const { node, depth } = entry;
    restore(node);
    if (!("children" in node)) continue;
    const children = node.children as Nodes[];
    for (const [index, child] of children.entries()) {
      const replacement =
        toProductNode({ node: child, body }) ??
        (depth >= MAX_DEPTH ? toSourceText({ node: child, body }) : null);
      if (replacement) children[index] = replacement;
      else pending.push({ node: child, depth: depth + 1 });
    }
  }
  return tree;
}

export function getSource({ node, body }: { node: Nodes; body: string }) {
  return body.slice(node.position?.start.offset, node.position?.end.offset);
}

function toProductNode({ node, body }: { node: Nodes; body: string }): ProductNode | null {
  if (node.type !== "paragraph") return null;
  // 同じ名前の link 定義があると参照リンクとして解釈されるため、木ではなく原文で見分ける
  const productId = /^::product\[([a-z0-9-]{1,60})\]$/.exec(getSource({ node, body }).trim())?.[1];
  return productId ? { type: "blogProduct", productId, position: node.position } : null;
}

function toSourceText({ node, body }: { node: Nodes; body: string }): Nodes | null {
  const text = { type: "text" as const, value: getSource({ node, body }), position: node.position };
  switch (node.type) {
    case "blockquote":
    case "list":
      return { type: "paragraph", children: [text], position: node.position };
    case "emphasis":
    case "strong":
    case "delete":
    case "link":
    case "linkReference":
      return text;
    default:
      return null;
  }
}

/**
 * 「$5 と $10」を数式にしない。Pandoc と同じく、開始の直後と終了の直前が空白のもの、
 * 終了の直後が数字のものは数式とみなさない。`$$` で囲む数式には適用しない。
 */
function keepDollarPricesAsText(this: Processor) {
  const extensions = this.data().micromarkExtensions ?? [];
  for (const extension of extensions.flat()) {
    const construct = extension.text?.[36];
    if (!construct || Array.isArray(construct)) continue;
    const { tokenize } = construct;
    construct.tokenize = function (effects, ok, nok) {
      const start = this.now();
      return tokenize.call(
        this,
        effects,
        (code) => {
          const source = this.sliceSerialize({ start, end: this.now() });
          const isPrice =
            !source.startsWith("$$") &&
            (/^\$\s|\s\$$/.test(source) || (code !== null && code >= 48 && code <= 57));
          return isPrice ? nok(code) : ok(code);
        },
        nok,
      );
    };
  }
}
