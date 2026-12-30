import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { BlogContent } from "@/features/blog/model";
import type { Draft } from "../draft/use-draft";
import { Editor } from "./editor";

// next/font は Next のビルドでだけ関数になる
vi.mock("@/lib/theme/site-fonts", () => ({ siteFontVariables: "" }));
vi.mock("@/features/blog/actions", () => ({}));

afterEach(cleanup);

function EditorWithBody({ body, onComposition }: { body: string; onComposition: () => void }) {
  const [content, setContent] = useState<BlogContent>({ title: "", excerpt: "", body, tags: [] });
  const draft = {
    content,
    change: (patch: Partial<BlogContent>) => setContent((current) => ({ ...current, ...patch })),
    handleCompositionStart: onComposition,
    handleCompositionEnd: onComposition,
  } as unknown as Draft;
  return (
    <Editor
      post={{ id: "p", kind: "article", slug: "s", publishedAt: null }}
      draft={draft}
      products={[]}
      onSlugChanged={() => {}}
    />
  );
}

function openCard({ body, selected }: { body: string; selected: string }) {
  const onComposition = vi.fn();
  render(<EditorWithBody body={body} onComposition={onComposition} />);
  const textarea = screen.getByLabelText<HTMLTextAreaElement>("Markdown");
  const start = body.indexOf(selected);
  textarea.setSelectionRange(start, start + selected.length);
  fireEvent.click(screen.getByRole("button", { name: "カード" }));
  return { textarea, onComposition };
}

const dialog = () => within(screen.getByRole("dialog", { name: "カードを入れる" }));
const insert = () => fireEvent.click(dialog().getByRole("button", { name: "入れる" }));

it("選んだ題名を、空行で囲んだカードに置き換えて本文へ戻る", async () => {
  const { textarea } = openCard({ body: "前の文 充電器 次の文", selected: "充電器" });
  expect(dialog().getByLabelText("題名（任意）")).toHaveValue("充電器");
  fireEvent.change(dialog().getByLabelText("URL"), {
    target: { value: "https://example.com/?a=1" },
  });
  insert();
  await waitFor(() =>
    expect(textarea).toHaveValue(
      "前の文 \n\n::card[充電器](<https://example.com/?a=1>)\n\n 次の文",
    ),
  );
  expect(textarea).toHaveFocus();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("使えない URL では閉じず、欄と理由を結び付けて伝える", () => {
  const { textarea } = openCard({ body: "http://example.com", selected: "http://example.com" });
  insert();
  const url = dialog().getByLabelText("URL");
  expect(url).toHaveFocus();
  expect(url).toBeInvalid();
  expect(url).toHaveAccessibleDescription("https:// で始まる URL を入れてください");
  expect(textarea).toHaveValue("http://example.com");
});

it("やめたら本文を変えず、次は選び直した文字から始める", async () => {
  const { textarea } = openCard({ body: "甲と乙", selected: "甲" });
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(textarea).toHaveValue("甲と乙");
  textarea.setSelectionRange(2, 3);
  fireEvent.click(await screen.findByRole("button", { name: "カード" }));
  expect(dialog().getByLabelText("題名（任意）")).toHaveValue("乙");
});

it("カードの題名の変換は、本文の自動保存を止めない", () => {
  const { textarea, onComposition } = openCard({ body: "", selected: "" });
  fireEvent.compositionStart(dialog().getByLabelText("題名（任意）"));
  expect(onComposition).not.toHaveBeenCalled();
  fireEvent.compositionStart(textarea);
  expect(onComposition).toHaveBeenCalledTimes(1);
});
