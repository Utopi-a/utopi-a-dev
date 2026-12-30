import { fireEvent, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { LinkCardImage } from "@/features/blog/embeds/link-card-image";

it("画像を読み込めないと、壊れた画像を残さず枠ごと消す", () => {
  const { container } = render(<LinkCardImage src="https://cdn.example/og.png" />);
  const image = container.querySelector("img") as HTMLImageElement;
  expect(image).toHaveAttribute("src", "https://cdn.example/og.png");
  fireEvent.error(image);
  expect(container).toBeEmptyDOMElement();
});
