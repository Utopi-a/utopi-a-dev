import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { SharePost } from "./share-post";

const url = "https://www.utopi-a.dev/blog/20261230-abc123";
const markdownLink = `[架空の記事](${url})`;
const element = <SharePost title="架空の記事" url={url} markdownLink={markdownLink} />;

function setup({ share }: { share?: (data: ShareData) => Promise<void> } = {}) {
  const user = userEvent.setup();
  Object.defineProperty(navigator, "share", { configurable: true, value: share });
  render(element);
  return user;
}

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "share");
});

describe("コピー", () => {
  test.each([
    { name: "リンクをコピー", copied: url, message: "リンクをコピーしました" },
    {
      name: "Markdown でコピー",
      copied: markdownLink,
      message: "Markdown のリンクをコピーしました",
    },
  ])("「$name」でコピーし、結果を伝える", async ({ name, copied, message }) => {
    const user = setup();
    await user.click(screen.getByRole("button", { name }));
    expect(await screen.findByText(message)).toBe(screen.getByRole("status"));
    expect(await navigator.clipboard.readText()).toBe(copied);
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  test("コピーできないときは選択済みの文字を出し、次に成功すると消す", async () => {
    const user = setup();
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValue(new DOMException("denied", "NotAllowedError"));
    await user.click(screen.getByRole("button", { name: "Markdown でコピー" }));
    const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "コピーする文字" });
    expect(field).toHaveValue(markdownLink);
    expect(field).toHaveFocus();
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, markdownLink.length]);
    expect(screen.getByRole("status")).toHaveTextContent("自動でコピーできませんでした");

    writeText.mockRestore();
    await user.click(screen.getByRole("button", { name: "リンクをコピー" }));
    expect(await screen.findByText("リンクをコピーしました")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("共有", () => {
  test("使えないブラウザと、サーバーが返す HTML にはボタンを出さない", () => {
    setup();
    expect(screen.queryByRole("button", { name: "共有" })).toBeNull();
    Object.defineProperty(navigator, "share", { configurable: true, value: async () => {} });
    expect(renderToStaticMarkup(element)).not.toContain("共有");
  });

  test("題名と記事の URL だけを渡す", async () => {
    const shared: ShareData[] = [];
    const user = setup({
      share: async (data) => {
        shared.push(data);
      },
    });
    await user.click(screen.getByRole("button", { name: "共有" }));
    expect(shared).toEqual([{ title: "架空の記事", url }]);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  test("取り消しても失敗と伝えない", async () => {
    const user = setup({
      share: () => Promise.reject(new DOMException("canceled", "AbortError")),
    });
    await user.click(screen.getByRole("button", { name: "共有" }));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  test("共有に失敗したら、選択済みのリンクを出す", async () => {
    const user = setup({
      share: () => Promise.reject(new DOMException("denied", "NotAllowedError")),
    });
    await user.click(screen.getByRole("button", { name: "共有" }));
    expect(await screen.findByText(/^共有できませんでした/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "コピーする文字" })).toHaveValue(url);
  });
});
