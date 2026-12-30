import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TagsField } from "./tags-field";

const used = ["カメラ", "写真", "TypeScript", "写真館"];

beforeEach(() => {
  // jsdom には無い
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

function Field({ initial, suggestions }: { initial: string[]; suggestions?: string[] }) {
  const [tags, setTags] = useState(initial);
  return (
    <>
      <label htmlFor="tags">タグ</label>
      <TagsField id="tags" tags={tags} suggestions={suggestions} onChange={setTags} />
      <output data-testid="tags">{JSON.stringify(tags)}</output>
    </>
  );
}

function setup({
  initial = [],
  suggestions = used,
}: {
  initial?: string[];
  suggestions?: string[];
} = {}) {
  render(<Field initial={initial} suggestions={suggestions} />);
  return { user: userEvent.setup(), input: screen.getByLabelText<HTMLInputElement>("タグ") };
}

const savedTags = () => JSON.parse(screen.getByTestId("tags").textContent ?? "");
const options = () => screen.queryAllByRole("option").map((option) => option.textContent);

it("候補が無いときは、区切りを保ったまま自由に入力できる", async () => {
  const { user, input } = setup({ suggestions: [] });
  await user.type(input, "写真、 測定， 写真, ");
  expect(input).toHaveValue("写真、 測定， 写真, ");
  expect(savedTags()).toEqual(["写真", "測定"]);
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("listbox")).toBeNull();
});

it("Tab で通っただけでは候補を出さず、押すと使用順に出す", async () => {
  const { user, input } = setup();
  await user.tab();
  expect(input).toHaveFocus();
  expect(options()).toEqual([]);
  await user.click(input);
  expect(options()).toEqual(used);
});

it.each([
  ["かめ", ["カメラ"]],
  ["ｔｙｐｅ", ["TypeScript"]],
  ["写真", ["写真館"]],
  ["無い", []],
])("「%s」で候補を絞る", async (typed, expected) => {
  const { user, input } = setup();
  await user.type(input, typed);
  expect(options()).toEqual(expected);
});

it("矢印で選んで Enter で入れ、続けて次のタグを打てる", async () => {
  const { user, input } = setup();
  await user.type(input, "測定, 写{ArrowDown}{ArrowDown}");
  expect(screen.getByRole("option", { selected: true })).toHaveTextContent("写真館");
  expect(input).toHaveAttribute(
    "aria-activedescendant",
    screen.getByRole("option", { selected: true }).id,
  );
  await user.keyboard("{Enter}");
  expect(input).toHaveValue("測定, 写真館, ");
  expect(options()).toEqual([]);
  await user.keyboard("旅");
  expect(savedTags()).toEqual(["測定", "写真館", "旅"]);
});

it("上矢印は末尾の候補から選ぶ", async () => {
  const { user, input } = setup();
  await user.click(input);
  await user.keyboard("{ArrowUp}");
  expect(screen.getByRole("option", { selected: true })).toHaveTextContent("写真館");
});

it("候補を選んでいない Enter では、入力した文字を変えない", async () => {
  const { user, input } = setup();
  await user.type(input, "写{Enter}");
  expect(input).toHaveValue("写");
  expect(savedTags()).toEqual(["写"]);
});

it("Escape は入力を残して候補だけ閉じ、下矢印で開き直せる", async () => {
  const { user, input } = setup();
  await user.type(input, "写{ArrowDown}{Escape}");
  expect(options()).toEqual([]);
  expect(input).toHaveValue("写");
  await user.keyboard("{ArrowDown}");
  expect(options()).toEqual(["写真", "写真館"]);
});

it("途中のタグだけを置き換え、ほかの欄にあるタグは候補に出さない", async () => {
  const { user, input } = setup({ initial: ["測定", "写", "カメラ"] });
  await user.click(input);
  input.setSelectionRange(5, 5);
  fireEvent.select(input);
  expect(options()).toEqual(["写真", "写真館"]);
  await user.click(screen.getByRole("option", { name: "写真" }));
  expect(input).toHaveValue("測定, 写真, カメラ");
  expect(input).toHaveFocus();
  expect(input.selectionStart).toBe("測定, 写真".length);
  await user.keyboard("{End}, ");
  expect(options()).toEqual(["TypeScript", "写真館"]);
});

it("変換中の Enter と矢印では候補を選ばない", async () => {
  const { user, input } = setup();
  await user.type(input, "写{ArrowDown}");
  fireEvent.compositionStart(input);
  fireEvent.keyDown(input, { key: "ArrowDown", isComposing: true });
  expect(screen.getByRole("option", { selected: true })).toHaveTextContent(/^写真$/);
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  fireEvent.compositionEnd(input);
  // Safari の確定の Enter
  fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
  expect(input).toHaveValue("写");
  fireEvent.keyDown(input, { key: "Enter", keyCode: 13 });
  expect(input).toHaveValue("写真, ");
});

it("変換中に候補を押すと、確定してから置き換える", async () => {
  const { user, input } = setup();
  const finishComposition = vi.fn(() => fireEvent.compositionEnd(input));
  await user.click(input);
  fireEvent.compositionStart(input);
  fireEvent.change(input, { target: { value: "かめ" } });
  input.addEventListener("blur", finishComposition, { once: true });
  await user.click(within(screen.getByRole("listbox")).getByText("カメラ"));
  expect(finishComposition).toHaveBeenCalledOnce();
  expect(input).toHaveValue("カメラ, ");
  expect(input).toHaveFocus();
  expect(savedTags()).toEqual(["カメラ"]);
});

it("ほかへ移ると候補を閉じる", async () => {
  const { user, input } = setup();
  await user.click(input);
  await user.tab();
  expect(options()).toEqual([]);
});

it("API で登録した読点入りのタグを開いても書き換えない", () => {
  const { input } = setup({ initial: ["旅、写真"] });
  expect(input).toHaveValue("旅、写真");
  expect(savedTags()).toEqual(["旅、写真"]);
});

const numbered = (count: number) => Array.from({ length: count }, (_, index) => `t${index}`);

it("10個までは警告せず、10個あれば候補を足さない", async () => {
  const { user, input } = setup({ initial: numbered(10) });
  expect(input).not.toHaveAccessibleDescription();
  await user.type(input, ", ");
  expect(options()).toEqual([]);
});

it("11個目は消さずに警告する", () => {
  const { input } = setup({ initial: numbered(11) });
  expect(input).toHaveAccessibleDescription("タグは10個までです（現在11個）");
  expect(input).toBeInvalid();
  expect(savedTags()).toHaveLength(11);
});

it("40文字は受け付け、41文字は消さずに警告する", async () => {
  const { user, input } = setup();
  await user.type(input, "あ".repeat(40));
  expect(input).not.toBeInvalid();
  await user.type(input, "あ");
  expect(input).toHaveAccessibleDescription("1つのタグは40文字までです");
  expect(savedTags()).toEqual(["あ".repeat(41)]);
});
