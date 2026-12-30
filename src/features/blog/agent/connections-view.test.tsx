import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { approveAgentAction } from "@/features/blog/agent/connection-actions";
import { ConnectionsView } from "./connections-view";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh: vi.fn() }) }));
vi.mock("@/features/blog/agent/connection-actions", () => ({
  approveAgentAction: vi.fn(),
  revokeAgentAction: vi.fn(),
}));

const request = { tokenHash: `0697e63d${"a".repeat(56)}`, name: "Claude" };

beforeEach(() => {
  replace.mockClear();
  render(<ConnectionsView connections={[]} request={request} now="2026-12-30T00:00:00.000Z" />);
});

it("許可に失敗したら理由を伝え、確認コードを残してやり直せる", async () => {
  expect(screen.getByText("0697-e63d")).toBeInTheDocument();
  const approve = screen.getByRole("button", { name: "許可する" });

  vi.mocked(approveAgentAction).mockRejectedValueOnce(new Error("offline"));
  await userEvent.click(approve);
  expect(await screen.findByRole("alert")).toHaveTextContent("サーバーに届きませんでした");

  vi.mocked(approveAgentAction).mockResolvedValueOnce({
    ok: false,
    code: "conflict",
    error: "この URL はもう使えません。",
  });
  await userEvent.click(approve);
  expect(await screen.findByRole("alert")).toHaveTextContent("この URL はもう使えません。");
  expect(replace).not.toHaveBeenCalled();
  expect(screen.getByText("0697-e63d")).toBeInTheDocument();
  expect(approve).toBeEnabled();
});
