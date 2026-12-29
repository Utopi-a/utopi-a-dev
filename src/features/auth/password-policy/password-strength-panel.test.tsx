import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PasswordStrengthPanel } from "@/features/auth/password-policy/password-strength-panel";

describe("PasswordStrengthPanel", () => {
  it("未入力時は要件の説明を表示", () => {
    render(<PasswordStrengthPanel password="" idPrefix="test" />);
    expect(screen.getByText(/8文字以上/)).toBeInTheDocument();
  });

  it("入力中は強さと条件を表示し、必須条件を満たしたことを読み上げる", () => {
    render(<PasswordStrengthPanel password="Abcd1234" idPrefix="test" />);
    expect(screen.getByText("パスワードの強さ")).toBeInTheDocument();
    expect(screen.getByText("英小文字（a–z）を含む")).toBeInTheDocument();
    expect(screen.getByText("12文字以上（任意）")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("必須条件を満たしています。");
    expect(screen.getAllByText("達成")).toHaveLength(4);
    expect(screen.getAllByText("未達成")).toHaveLength(2);
  });

  it("弱いパスワードは必須未達の案内", () => {
    render(<PasswordStrengthPanel password="abc" idPrefix="test" />);
    expect(screen.getByRole("status")).toHaveTextContent("満たしていない必須条件があります。");
  });

  it("任意の条件も満たすと読み上げが変わる", () => {
    render(<PasswordStrengthPanel password={"Aa1!".repeat(3)} idPrefix="test" />);
    expect(screen.getByRole("status")).toHaveTextContent("すべての条件を満たしています。");
  });
});
