import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { LinkCard } from "./link-card";
import { describeMerchant } from "./merchant";

const href = "https://jp.mercari.com/item/m12345678901";
const props = { href, merchant: describeMerchant({ href }), rel: "noopener" };

test("販売元と商品名を一度ずつ示し、商品全体が一つのリンクになる", () => {
  render(
    <LinkCard
      {...props}
      metadata={{ title: "キーボード by メルカリ", description: "ショップの定型文" }}
    />,
  );
  const link = screen.getByRole("link", {
    name: "メルカリで「キーボード」を見る（新しいタブで開く）",
  });
  expect(link).toHaveAttribute("href", href);
  expect(link.textContent).toBe("メルカリキーボード");
});

test("原稿で付けた題名の末尾は省略しない", () => {
  render(<LinkCard {...props} title="作品 by メルカリ" metadata={{ title: "取得した名前" }} />);
  expect(screen.getByText("作品 by メルカリ")).toBeVisible();
});

test("商品情報が取れなくても店名と商品IDで区別できる", () => {
  render(<LinkCard {...props} />);
  expect(screen.getByText("メルカリ")).toBeVisible();
  expect(screen.getByText("商品ID: m12345678901")).toBeVisible();
});

test("商品を特定できない短縮リンクは店名を一度だけ読み上げる", () => {
  const href = "https://amzn.to/abc123";
  render(
    <LinkCard
      href={href}
      merchant={describeMerchant({ href })}
      rel="sponsored nofollow noopener"
    />,
  );
  expect(screen.getByRole("link", { name: "Amazon（新しいタブで開く）" })).toHaveAttribute(
    "href",
    href,
  );
});
