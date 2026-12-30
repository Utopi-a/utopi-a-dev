import type { Nodes } from "mdast";
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "@/features/blog/markdown/parse-markdown";
import { formatMarkdown, type MarkdownFormat } from "./markdown-format";

/** 本文の `‹` と `›` で選択範囲を、`|` でカーソルを表す。 */
function apply({ marked, format }: { marked: string; format: MarkdownFormat }) {
  const caret = marked.indexOf("|");
  const start = caret === -1 ? marked.indexOf("‹") : caret;
  const end = caret === -1 ? marked.indexOf("›") - 1 : caret;
  const value = marked.replace(/[‹›|]/g, "");
  const edit = formatMarkdown({ value, start, end, format });
  const result = value.slice(0, edit.from) + edit.text + value.slice(edit.to);
  const { selectStart, selectEnd } = edit;
  return selectStart === selectEnd
    ? `${result.slice(0, selectStart)}|${result.slice(selectStart)}`
    : `${result.slice(0, selectStart)}‹${result.slice(selectStart, selectEnd)}›${result.slice(selectEnd)}`;
}

function outline(marked: string) {
  const print = (node: Nodes): string => {
    if (node.type === "text") return node.value;
    if ("children" in node) return `${node.type}(${node.children.map(print).join("|")})`;
    return "value" in node ? `${node.type}(${node.value})` : node.type;
  };
  return parseMarkdown({ body: marked.replace(/[‹›]|(?<!\|)\|(?!\|)/g, "") })
    .children.map(print)
    .join(" ");
}

type Case = [format: MarkdownFormat, before: string, after: string];

describe("行内の書式", () => {
  it.each<Case>([
    ["bold", "これは‹大事›です", "これは**‹大事›**です"],
    ["italic", "‹共役 $x^*y^*$ を使う›", "*‹共役 $x^*y^*$ を使う›*"],
    ["italic", "‹[x](https://a.b/c*d*e)›", "*‹[x](https://a.b/c*d*e)›*"],
    ["italic", "これは‹大事›です", "これは*‹大事›*です"],
    ["strike", "これは‹大事›です", "これは~~‹大事›~~です"],
    ["code", "‹a›です", "`‹a›`です"],
    ["math", "‹x^2›です", "$‹x^2›$です"],
    ["bold", "‹ 大事 ›です", " **‹大事›** です"],
  ])("%s で %j を囲む", (format, before, after) => {
    expect(apply({ marked: before, format })).toBe(after);
  });

  it.each<Case>([
    ["bold", "前|後", "前**‹太字›**後"],
    ["italic", "|", "*‹斜体›*"],
    ["strike", "|", "~~‹打ち消し›~~"],
    ["code", "|", "`‹コード›`"],
    ["math", "|", "$‹数式›$"],
  ])("%s を空の選択に付けると、書き換える文字を選ぶ", (format, before, after) => {
    expect(apply({ marked: before, format })).toBe(after);
  });

  it.each<Case>([
    ["bold", "**‹太字›**", "‹太字›"],
    ["bold", "‹**太字**›", "‹太字›"],
    ["bold", "‹***両方***›", "‹*両方*›"],
    ["bold", "‹___両方___›", "‹_両方_›"],
    ["bold", "は**‹「重要」›**です", "は‹「重要」›です"],
    ["bold", "***‹両方›***", "*‹両方›*"],
    ["italic", "***‹両方›***", "**‹両方›**"],
    ["italic", "**‹太字›**", "***‹太字›***"],
    ["strike", "~~‹消す›~~", "‹消す›"],
    ["code", "`‹a›`", "‹a›"],
    ["code", "‹``a`b``›", "‹a`b›"],
    ["math", "‹$x$›", "‹x›"],
    ["bold", "**‹太字›の続き**", "‹太字›の続き"],
    ["bold", "**太|字**", "太|字"],
    ["bold", "__‹太字›__", "‹太字›"],
    ["code", "`a|b`", "a|b"],
    ["bold", "**|**", "|"],
    ["code", "`|`", "|"],
  ])("%s を %j でもう一度使うと外す", (format, before, after) => {
    expect(apply({ marked: before, format })).toBe(after);
  });

  it.each([
    ["これは‹「重要」›です", "paragraph(これは「|strong(重要)|」です)"],
    ["‹注意。›続き", "paragraph(strong(注意)|。続き)"],
    ["これは‹`a`›です", "paragraph(これは |strong(inlineCode(a))| です)"],
    ["‹**a** と **b**›", "paragraph(strong(a と b))"],
    ["‹*a* と b›", "paragraph(strong(emphasis(a)| と b))"],
    ["‹`x**y**z` と **b**›", "paragraph(strong(inlineCode(x**y**z)| と b))"],
  ])("%j は太字として表示される", (marked, expected) => {
    expect(outline(apply({ marked, format: "bold" }))).toBe(expected);
  });

  it("複数行では行頭の記号の後ろを行ごとに囲み、もう一度使うと戻す", () => {
    const wrapped = apply({ marked: "‹- 甲\n\n> 乙›", format: "bold" });
    expect(wrapped).toBe("- ‹**甲**\n\n> **乙**›");
    expect(apply({ marked: wrapped, format: "bold" })).toBe("- ‹甲\n\n> 乙›");
  });

  it.each<[MarkdownFormat, string, string]>([
    ["code", "‹a`b›", "a`b"],
    ["code", "‹`a``›", "`a``"],
    ["math", "‹a$b›", "a$b"],
    ["math", "‹x›5", "x"],
  ])("%s は %j の記号とぶつからない長さで囲み、もう一度使うと戻す", (format, marked, value) => {
    const wrapped = apply({ marked, format });
    const type = format === "code" ? "inlineCode" : "inlineMath";
    expect(outline(wrapped)).toContain(`${type}(${value})`);
    expect(apply({ marked: wrapped, format })).toBe(marked);
  });
});

describe("行の書式", () => {
  it.each<Case>([
    ["h2", "見出しに|する", "## 見出しに|する"],
    ["h3", "## 題|", "### 題|"],
    ["h4", "#### 題|", "題|"],
    ["h5", "- 題|", "##### 題|"],
    ["h6", "|", "###### ‹見出し›"],
    ["bullet", "|", "- ‹項目›"],
    ["bullet", "> |", "> - ‹項目›"],
    ["bullet", "* 甲|", "甲|"],
    ["bullet", "- [ ] 甲|", "- 甲|"],
    ["task", "1. 甲|", "- [ ] 甲|"],
    ["quote", "|", "> ‹引用›"],
    ["quote", "> 甲|", "甲|"],
    ["numbered", "1. 甲\n2. 乙\n|", "1. 甲\n2. 乙\n3. ‹項目›"],
  ])("%s を %j に使う", (format, before, after) => {
    expect(apply({ marked: before, format })).toBe(after);
  });

  it.each<Case>([
    ["bullet", "‹甲\n\n乙\n›丙", "‹- 甲\n\n- 乙›\n\n丙"],
    ["numbered", "‹- 甲\n  - 乙\n  - 丙\n- 丁›", "‹1. 甲\n   1. 乙\n   2. 丙\n2. 丁›"],
    ["task", "‹甲\n- [x] 乙›", "‹- [ ] 甲\n- [x] 乙›"],
    ["bullet", "‹- 甲\n  続き\n- 乙›", "‹甲\n  続き\n乙›"],
    ["quote", "‹甲\n\n乙›", "‹> 甲\n>\n> 乙›"],
    ["quote", "‹> 甲\n>\n> 乙›", "‹甲\n\n乙›"],
    ["quote", "‹  - 甲\n    - 乙›", "‹  > - 甲\n  >   - 乙›"],
    ["h2", "‹甲\n乙›", "‹## 甲\n## 乙›"],
  ])("%s を複数行に使う: %j", (format, before, after) => {
    expect(apply({ marked: before, format })).toBe(after);
  });

  it.each<Case>([
    ["bullet", "前\n甲|\n後", "前\n\n- 甲|\n\n後"],
    ["bullet", "- 前\n- 甲|\n- 後", "- 前\n\n甲|\n\n- 後"],
    ["bullet", "> 前\n> 甲|", "> 前\n>\n> - 甲|"],
    ["quote", "前\n甲|\n後", "前\n\n> 甲|\n\n後"],
    ["quote", "> 前\n> 甲|", "> 前\n\n甲|"],
    ["quote", "> 前\n甲|", "> 前\n> 甲|"],
  ])("%s は続きとみなされる隣の行との間を空ける: %j", (format, before, after) => {
    expect(apply({ marked: before, format })).toBe(after);
  });

  it("番号に変えても入れ子が保たれる", () => {
    const list = apply({ marked: "‹- 甲\n  - 乙\n- 丙›", format: "numbered" });
    expect(outline(list)).toBe(
      "list(listItem(paragraph(甲)|list(listItem(paragraph(乙))))|listItem(paragraph(丙)))",
    );
  });
});

describe("コード、数式、区切り線", () => {
  it.each<Case>([
    ["fence", "|", "```‹text›\nコード\n```\n"],
    ["fence", "前\n‹a\n  b›\n後", "前\n\n```‹text›\na\n  b\n```\n\n後"],
    ["fence", "前の文|\n次の文", "前の文\n\n```‹text›\nコード\n```\n\n次の文"],
    ["fence", "‹a\n```\nb›", "````‹text›\na\n```\nb\n````\n"],
    ["fence", "- 甲\n\n  ‹a›\n\n- 乙", "- 甲\n\n  ```‹text›\n  a\n  ```\n\n- 乙"],
    ["fence", "> 前\n> ‹a›", "> 前\n>\n> ```‹text›\n> a\n> ```\n"],
    ["mathBlock", "|", "$$\n‹数式›\n$$\n"],
    ["mathBlock", "前\n\n‹x^2›\n\n後", "前\n\n$$\n‹x^2›\n$$\n\n後"],
    ["code", "‹a\nb›", "```‹text›\na\nb\n```\n"],
    ["rule", "|", "---\n|"],
    ["rule", "前|\n後", "前\n\n---\n\n|後"],
    ["rule", "|後", "---\n\n|後"],
    ["rule", "‹前›\n\n後", "前\n\n---\n|\n後"],
  ])("%s を %j に使う", (format, before, after) => {
    expect(apply({ marked: before, format })).toBe(after);
  });

  it.each<Case>([
    ["fence", "前\n\n```‹text›\na\nb\n```\n\n後", "前\n\n‹a\nb›\n\n後"],
    ["fence", "```\na|b\n```", "a|b"],
    ["fence", "- ```\n  a|\n  ```", "-\n  a|"],
    ["mathBlock", "$$\n‹x›\n$$", "‹x›"],
  ])("%s の中でもう一度使うと囲みを外す: %j", (format, before, after) => {
    expect(apply({ marked: before, format })).toBe(after);
  });

  it("閉じた囲みの後ろでは、新しい囲みを作る", () => {
    const result = apply({ marked: "```\na\n```\n\n‹b›", format: "fence" });
    expect(outline(result)).toBe("code(a) code(b)");
  });
});

describe("改行", () => {
  it.each<Case>([
    ["break", "前|後", "前\\\n|後"],
    ["break", "前|\n後", "前\\\n|後"],
    ["break", "- 前|後", "- 前\\\n  |後"],
    ["break", "> 前|後", "> 前\\\n> |後"],
    ["break", "‹前›後", "前\\\n|後"],
    ["break", "‹一\n二\n\n三›", "‹一\\\n二\n\n三›"],
    ["break", "|", "\n|"],
  ])("%s を %j に使う", (format, before, after) => {
    expect(apply({ marked: before, format })).toBe(after);
  });

  it.each(["前|後", "- 前|後", "> 前|後", "前|\n後"])("%j は同じ段落の中で改行する", (marked) => {
    expect(outline(apply({ marked, format: "break" }))).toContain("paragraph(前|break|後)");
  });
});

describe("リンクと画像", () => {
  it.each<Case>([
    ["link", '[a|](https://b.c "題")', "‹a›"],
    ["link", "|", "[‹リンクの文字›](https://)"],
    ["link", "‹公式サイト›です", "[公式サイト](‹https://›)です"],
    ["link", "‹https://example.com/a›", "[‹リンクの文字›](https://example.com/a)"],
    ["link", "‹www.example.com›", "[‹リンクの文字›](https://www.example.com)"],
    ["link", "‹https://example.com/a_(b)›", "[‹リンクの文字›](<https://example.com/a_(b)>)"],
    ["link", "‹a]b›", "[a\\]b](‹https://›)"],
    ["link", "すごい!‹ここ›", "すごい! [ここ](‹https://›)"],
    ["link", "- ‹甲\n- 乙›", "- [甲](‹https://›)\n- 乙"],
    ["link", "[公式](‹https://›)", "‹公式›"],
    ["link", "‹[公式](https://example.com)›", "‹公式›"],
    ["image", "|", "![‹画像の説明›](https://)"],
    ["image", "‹夕焼け›", "![夕焼け](‹https://›)"],
    ["image", "‹/blog/media/x›", "![‹画像の説明›](/blog/media/x)"],
    ["image", "![‹夕焼け›](https://example.com/a.png)", "‹夕焼け›"],
  ])("%s を %j に使う", (format, before, after) => {
    expect(apply({ marked: before, format })).toBe(after);
  });

  it.each<Case>([
    [
      "reference",
      "‹公式›です\n\n~~~ts\nconst a=1;",
      "[公式][ref-1]です\n\n[ref-1]: ‹https://›\n\n~~~ts\nconst a=1;",
    ],
    [
      "reference",
      "‹公式›です\n\n- ```ts\n  const a=1;\n  ```\n\n結び",
      "[公式][ref-1]です\n\n- ```ts\n  const a=1;\n  ```\n\n結び\n\n[ref-1]: ‹https://›",
    ],
    [
      "reference",
      "‹公式›です\n\n- $$\n  x\n  $$",
      "[公式][ref-1]です\n\n- $$\n  x\n  $$\n\n[ref-1]: ‹https://›",
    ],
    ["reference", "‹公式›です", "[公式][ref-1]です\n\n[ref-1]: ‹https://›"],
    ["reference", "‹公式›\n", "[公式][ref-1]\n\n[ref-1]: ‹https://›\n"],
    ["reference", "‹https://a.example›", "[‹リンクの文字›][ref-1]\n\n[ref-1]: https://a.example"],
    [
      "reference",
      "[甲][ref-1] ‹乙›\n\n[ref-1]: https://a.example",
      "[甲][ref-1] [乙][ref-2]\n\n[ref-1]: https://a.example\n[ref-2]: ‹https://›",
    ],
    ["reference", "[甲][REF-4] ‹乙›", "[甲][REF-4] [乙][ref-5]\n\n[ref-5]: ‹https://›"],
    [
      "reference",
      "‹https://a.example›\n\n[公式]: https://a.example",
      "[‹リンクの文字›][公式]\n\n[公式]: https://a.example",
    ],
    [
      "reference",
      "甲[^1] ‹乙›\n\n[^1]: 注",
      "甲[^1] [乙][ref-1]\n\n[^1]: 注\n\n[ref-1]: ‹https://›",
    ],
    ["reference", "‹[公式][ref-1]›\n\n[ref-1]: /a", "‹公式›\n\n[ref-1]: /a"],
    ["reference", "[ref-1]: ‹https://›", "[ref-1]: ‹https://›"],
  ])("%s を %j に使う", (format, before, after) => {
    expect(apply({ marked: before, format })).toBe(after);
  });
});

const FORMATS: MarkdownFormat[] = [
  "bold",
  "italic",
  "strike",
  "code",
  "math",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "bullet",
  "numbered",
  "task",
  "quote",
  "fence",
  "mathBlock",
  "rule",
  "break",
  "link",
  "image",
  "reference",
];

it.each(FORMATS)("%s は、どの選択範囲でも文字を失わず、本文の範囲内を返す", (format) => {
  const value = "「甲」と乙。\n- **丙**\n  続き\n\n> `丁`!\n\n```js\n戊\n```\n己";
  const letters = [..."甲乙丙続き丁戊己"];
  for (let start = 0; start <= value.length; start += 1) {
    for (let end = start; end <= value.length; end += 1) {
      const edit = formatMarkdown({ value, start, end, format });
      const result = value.slice(0, edit.from) + edit.text + value.slice(edit.to);
      const isSafe =
        0 <= edit.from &&
        edit.from <= edit.to &&
        edit.to <= value.length &&
        edit.from <= edit.selectStart &&
        edit.selectStart <= edit.selectEnd &&
        edit.selectEnd <= result.length &&
        !result.includes("undefined") &&
        letters.every((letter) => result.includes(letter));
      if (!isSafe) expect({ start, end, edit, result }).toBe("文字と範囲が保たれる");
    }
  }
});

it("表の複数行は各セルだけ強調し、区切り行を残す", () => {
  const value = "| a | b |\n| --- | --- |\n| c | d |";
  const edit = formatMarkdown({ value, start: 0, end: value.length, format: "bold" });
  const result = value.slice(0, edit.from) + edit.text + value.slice(edit.to);
  expect(result).toBe("| **a** | **b** |\n| --- | --- |\n| **c** | **d** |");
  expect(parseMarkdown({ body: result }).children[0].type).toBe("table");
});
