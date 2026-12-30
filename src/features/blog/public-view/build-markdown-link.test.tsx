import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { renderMarkdown } from "@/features/blog/markdown/render-markdown";
import { buildMarkdownLink } from "./build-markdown-link";

const url = "https://www.utopi-a.dev/blog/20261230-abc123";

describe("buildMarkdownLink", () => {
  test("普通の題名は、そのままリンクの文字にする", () => {
    expect(buildMarkdownLink({ title: "充電器を (2 台) 比べる", url })).toBe(
      `[充電器を (2 台) 比べる](${url})`,
    );
  });

  test.each([
    "[速報] 充電器](https://example.com/) を比べる",
    "**強調** _斜体_ ~~消す~~ `code`",
    "末尾の \\",
    "<b>&amp; $a^2$ ![画像]",
    "^1",
    "https://example.com/ を読む",
  ])("%s を貼っても、同じ題名のリンク 1 つになる", (title) => {
    const { content } = renderMarkdown({
      kind: "article",
      body: buildMarkdownLink({ title, url }),
      images: new Map(),
      renderProduct: () => null,
    });
    const { container } = render(content);
    expect(screen.getByRole("link")).toHaveAttribute("href", url);
    expect(screen.getByRole("link").textContent).toBe(title);
    expect(container.textContent?.trim()).toBe(title);
  });

  test("題名の改行は空白にして 1 行に収める", () => {
    expect(buildMarkdownLink({ title: "一行目\n\n二行目", url })).toBe(`[一行目 二行目](${url})`);
  });
});
