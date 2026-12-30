import "@/features/blog/markdown/blog-prose.css";

import type { Root } from "hast";
import { type Components, type ExtraProps, toJsxRuntime } from "hast-util-to-jsx-runtime";
import type { ComponentProps, ReactNode } from "react";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import { unified } from "unified";
import { buildAssetUrl } from "@/features/blog/assets/asset-url";
import { buildTree, describeMissingImage, PRODUCT_TAG } from "@/features/blog/markdown/build-tree";
import { CopyCodeButton } from "@/features/blog/markdown/copy-code-button";
import { findImageAssetId } from "@/features/blog/markdown/media-url";
import { EMBED_TAG, type ResolveLink, resolveLinks } from "@/features/blog/markdown/resolve-links";
import type { BlogImage, BlogPostKind } from "@/features/blog/model";

export type TocItem = { id: string; text: string; depth: 2 | 3 };

/** 最上位のブロック。描画した要素には同じ番号の data-block 属性が付く。 */
export type MarkdownBlock = { index: number; source: string };

export type RenderedMarkdown = {
  content: ReactNode;
  toc: TocItem[];
};

const decorate = unified()
  .use(rehypeHighlight)
  // MathML だけを出し、KaTeX の CSS と font を配らない
  .use(rehypeKatex, { output: "mathml", trust: false, strict: "ignore", maxExpand: 1000 })
  .freeze();

/**
 * 記事は CommonMark + GFM の改行のまま、短文だけ改行を <br> にする。
 * 生の HTML は実行せず、書かれた文字として出す。
 */
export function renderMarkdown({
  kind,
  body,
  images,
  renderProduct,
  resolveLink,
  idPrefix,
}: {
  kind: BlogPostKind;
  body: string;
  images: ReadonlyMap<string, BlogImage>;
  renderProduct: (options: { productId: string }) => ReactNode;
  /** 戻る前に、本文のすべてのリンクについて呼び終える */
  resolveLink?: ResolveLink;
  /** 1 ページに複数の本文を並べるとき、見出しと脚注の id が重ならないように付ける */
  idPrefix?: string;
}): RenderedMarkdown {
  const { tree, toc } = buildTree({ kind, body, idPrefix });
  const embeds = resolveLink ? resolveLinks({ tree, body, kind, resolveLink }) : [];
  const components = {
    img: ({ node: _node, ...props }: ComponentProps<"img"> & ExtraProps) => (
      <MarkdownImage {...props} images={images} />
    ),
    pre: CodeBlock,
    table: ScrollableTable,
    [PRODUCT_TAG]: (props: { "data-product-id": string; "data-block"?: number }) => {
      const product = renderProduct({ productId: props["data-product-id"] });
      return product ? (
        <div className="blog-product" data-block={props["data-block"]}>
          {product}
        </div>
      ) : null;
    },
    [EMBED_TAG]: (props: { "data-embed": number; "data-block"?: number }) => (
      <div className="blog-embed" data-block={props["data-block"]}>
        {embeds[props["data-embed"]]}
      </div>
    ),
  } as Components;
  const content = toJsxRuntime(decorate.runSync(tree) as Root, {
    Fragment,
    jsx,
    jsxs,
    components,
    passNode: true,
  });
  return { content, toc };
}

function MarkdownImage({
  src,
  alt = "",
  title,
  images,
}: ComponentProps<"img"> & { images: ReadonlyMap<string, BlogImage> }) {
  const url = String(src);
  const id = findImageAssetId(url);
  if (!id) {
    return (
      // biome-ignore lint/performance/noImgElement: 任意の外部画像を next/image の中継対象にしない
      <img
        src={url}
        alt={alt}
        title={title}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
      />
    );
  }
  const image = images.get(id);
  if (!image) return <span className="blog-missing-image">{describeMissingImage({ alt })}</span>;
  const srcSet = image.widths
    .map((width) => `${buildAssetUrl({ id, width })} ${width}w`)
    .join(", ");
  return (
    // biome-ignore lint/performance/noImgElement: 縮小済みの画像を配信元がそのまま返す
    <img
      src={buildAssetUrl({ id })}
      srcSet={srcSet || undefined}
      sizes="(min-width: 768px) 696px, 100vw"
      width={image.width}
      height={image.height}
      alt={alt}
      title={title}
      loading="lazy"
      decoding="async"
    />
  );
}

function CodeBlock({
  node,
  children,
  "data-block": block,
}: ComponentProps<"pre"> & ExtraProps & { "data-block"?: number }) {
  const code = node?.children[0];
  const classNames = code?.type === "element" ? code.properties.className : null;
  const language = Array.isArray(classNames)
    ? classNames.map(String).find((name) => name.startsWith("language-"))
    : null;
  return (
    <div className="blog-code" data-block={block}>
      <div className="blog-code-header">
        <span>{language?.slice("language-".length)}</span>
        <CopyCodeButton />
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: 横に長いコードをキーボードでスクロールできるようにする */}
      <pre tabIndex={0}>{children}</pre>
    </div>
  );
}

function ScrollableTable({
  children,
  "data-block": block,
}: ComponentProps<"table"> & { "data-block"?: number }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: fieldset は表の枠に使えない
    // biome-ignore lint/a11y/noNoninteractiveTabindex: 横に長い表をキーボードでスクロールできるようにする
    <div className="blog-table" role="group" aria-label="表" tabIndex={0} data-block={block}>
      <table>{children}</table>
    </div>
  );
}
