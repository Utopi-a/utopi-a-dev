import { expect, test } from "vitest";
import { continueList } from "./markdown-input";
import { makeTable } from "./markdown-table";

test.each([
  ["1. 前項", "\n2. "],
  ["  9) 前項", "\n  10) "],
  ["- [x] 済", "\n- [ ] "],
  ["$$\n- x\n$$\n- 本文", "\n- "],
  ["$$x$$\n- 本文", "\n- "],
  ["- $$\n  x\n  $$\n- y", "\n- "],
  ["1. ~~~\n   x\n   ~~~\n2. y", "\n3. "],
  ["* 通常", "\n* "],
])("行末でリストを続ける %s", (value, text) => {
  const start = value.length;
  expect(continueList({ value, start, end: start })).toEqual({
    from: start,
    to: start,
    text,
    selectStart: start + text.length,
    selectEnd: start + text.length,
  });
});
test.each([
  "文章",
  "    - 字下げコード",
  "$$\n- x",
  "$$\n- ",
  "$$$\n$$\n- x",
  "- ~~~\n  - コード",
  "- $$\n  - x",
  "~~~\n- コード",
  "\x60\x60\x60md\n- 例",
  "- - -",
  "* * *",
])("リストを補完しない %s", (value) => {
  expect(continueList({ value, start: value.length, end: value.length })).toBeNull();
});
test("選択中と行の途中では Enter を変更しない", () => {
  const value = "- 本文";
  expect(continueList({ value, start: 3, end: 3 })).toBeNull();
  expect(continueList({ value, start: 2, end: 4 })).toBeNull();
});
test("選択した範囲の表を変換し、セル内の縦棒と前後の段落を保つ", () => {
  const source = "品名\t個数\na|b\t2";
  const value = `前${source}後`;
  const result = makeTable({ value, start: 1, end: 1 + source.length, columns: 2, rows: 1 });
  expect(result?.text).toBe("\n\n| 品名 | 個数 |\n| --- | --- |\n| a\\|b | 2 |\n\n");
});
test("大きな選択範囲は行や列を捨てず変換を断る", () => {
  const value = `${"x\t".repeat(21)}a`;
  expect(makeTable({ value, start: 0, end: value.length, columns: 3, rows: 1 })).toBeNull();
});
