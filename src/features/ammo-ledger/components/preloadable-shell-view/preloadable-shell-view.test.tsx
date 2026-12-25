import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createPreloadableShellView } from "./preloadable-shell-view";

const LoadedView = () => <p>画面</p>;
const LazyView = () => <p>読み込み中</p>;

describe("createPreloadableShellView", () => {
  it("先読みが済んでいれば、読み込み表示をはさまずに画面を出す", async () => {
    const { View, preload } = createPreloadableShellView({
      LazyView,
      load: async () => LoadedView,
    });
    await act(async () => preload());

    render(<View />);

    expect(screen.getByText("画面")).toBeVisible();
  });

  it("先読みの途中で開いた画面は、読み込みが終わっても作り直さない", async () => {
    const { View, preload } = createPreloadableShellView({
      LazyView,
      load: async () => LoadedView,
    });
    const { rerender } = render(<View />);
    await act(async () => preload());

    rerender(<View />);

    expect(screen.getByText("読み込み中")).toBeVisible();
  });

  it("先読みに失敗しても、次に開くときの読み込みに任せる", async () => {
    const load = vi.fn().mockRejectedValue(new Error("offline"));
    const { View, preload } = createPreloadableShellView({ LazyView, load });
    await act(async () => preload());

    render(<View />);

    expect(screen.getByText("読み込み中")).toBeVisible();
  });
});
