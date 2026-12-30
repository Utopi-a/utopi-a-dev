import type { Root } from "hast";
import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { expect, test } from "vitest";
import examples from "@/features/blog/markdown/commonmark-spec/spec-0.31.2.json";
import { parseMarkdown } from "@/features/blog/markdown/parse-markdown";

/**
 * 生の HTML は文字として出すと決めているため、HTML をそのまま通す例は比べられない。
 * 専用の 2 節と、ほかの節で HTML のタグを含む例を除く。
 */
const htmlSections = new Set(["HTML blocks", "Raw HTML"]);
const htmlInOtherSections = new Set([
  21, 31, 201, 344, 475, 476, 477, 491, 494, 524, 536, 642, 643,
]);

/** GFM は裸の URL とメールアドレスもリンクにすると定めているため、CommonMark と結果が違う例。 */
const gfmAutolinks = new Set([602, 606, 608, 611, 612]);

const comparable = examples.filter(
  ({ example, section }) =>
    !htmlSections.has(section) && !htmlInOtherSections.has(example) && !gfmAutolinks.has(example),
);

test.each(comparable)("CommonMark 0.31.2 の例 $example（$section）", ({ markdown, html }) => {
  expect(normalize(render(markdown))).toEqual(normalize(html));
});

function render(markdown: string) {
  const tree = unified()
    .use(remarkRehype)
    .runSync(parseMarkdown({ body: markdown })) as Root;
  return renderToStaticMarkup(toJsxRuntime(tree, { Fragment, jsx, jsxs }));
}

/** 要素の間の改行と属性の順は、仕様の例でも意味を持たないので比べない。 */
function normalize(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  // React が画像の先読み用に足す要素。Markdown の変換結果ではない
  for (const link of template.content.querySelectorAll("link")) link.remove();
  return describeNodes(template.content, false);
}

type Described = string | { name: string; attributes: string[]; children: Described[] };

function describeNodes(parent: Node, isPreformatted: boolean): Described[] {
  return [...parent.childNodes].flatMap((node): Described[] => {
    if (node instanceof Element) {
      const name = node.tagName.toLowerCase();
      const attributes = [...node.attributes].map(({ name, value }) => `${name}=${value}`).sort();
      const children = describeNodes(node, isPreformatted || name === "pre");
      return [{ name, attributes, children }];
    }
    const text = node.textContent ?? "";
    if (isPreformatted) return [text];
    return text.trim() ? [text.replace(/\n+$/, "").replace(/^\n+/, "")] : [];
  });
}
