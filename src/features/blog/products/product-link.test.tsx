import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductLink } from "./product-link";

const sendBeacon = vi.fn();
const link = { provider: "公式", url: "https://maker.invalid/tester", affiliate: false };
const product = { id: "usb-tester", name: "試験用の商品" };
const click = JSON.stringify({ postId: "post-1", productId: "usb-tester", provider: "公式" });

beforeEach(() => {
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: sendBeacon });
});

afterEach(() => {
  sendBeacon.mockReset();
  Reflect.deleteProperty(navigator, "sendBeacon");
});

function renderLink({ postId }: { postId: string | null }) {
  render(<ProductLink link={link} postId={postId} product={product} />);
  return screen.getByRole("link", { name: /公式/ });
}

/** 画面が遷移を止めなかったか。jsdom は遷移できないので、確かめた後に止める。 */
function clickAndCheckNavigation(anchor: HTMLElement) {
  let wasAllowed = false;
  const stopAfterCheck = (event: Event) => {
    wasAllowed = !event.defaultPrevented;
    event.preventDefault();
  };
  window.addEventListener("click", stopAfterCheck, { once: true });
  fireEvent.click(anchor);
  return wasAllowed;
}

describe("ProductLink", () => {
  it("商品の URL へ直接つなぎ、クリックを 1 回だけ送る", () => {
    const anchor = renderLink({ postId: "post-1" });
    expect(anchor).toHaveAttribute("href", link.url);
    expect(clickAndCheckNavigation(anchor)).toBe(true);
    expect(sendBeacon.mock.calls).toEqual([["/api/blog/click", click]]);
  });

  it("中央のボタンで開いたときだけ数え、右クリックは数えない", () => {
    const anchor = renderLink({ postId: "post-1" });
    fireEvent(anchor, new MouseEvent("auxclick", { button: 2, bubbles: true }));
    expect(sendBeacon).not.toHaveBeenCalled();
    fireEvent(anchor, new MouseEvent("auxclick", { button: 1, bubbles: true }));
    expect(sendBeacon).toHaveBeenCalledTimes(1);
  });

  it("プレビューでは送らない", () => {
    expect(clickAndCheckNavigation(renderLink({ postId: null }))).toBe(true);
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it("計測に失敗しても遷移を止めない", () => {
    sendBeacon.mockImplementation(() => {
      throw new TypeError("blocked");
    });
    expect(clickAndCheckNavigation(renderLink({ postId: "post-1" }))).toBe(true);
    expect(sendBeacon).toHaveBeenCalled();
  });
});
