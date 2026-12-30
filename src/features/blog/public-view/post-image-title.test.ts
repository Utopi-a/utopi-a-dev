import { expect, it } from "vitest";
import { layoutPostTitle } from "./post-image-title";

it("和文と欧文の題名を意味の切れ目で折り返す", () => {
  const { lines } = layoutPostTitle({ title: "MacBook Proを買い替えました" });
  expect(lines).toEqual(["MacBook Proを", "買い替えました"]);
});
it("短い題名は改行と連続する空白を整理して一行にする", () => {
  expect(layoutPostTitle({ title: "  年末でワロタ  " }).lines).toEqual(["年末でワロタ"]);
  expect(layoutPostTitle({ title: "MacBook\n   Pro" }).lines).toEqual(["MacBook Pro"]);
});
it("和文の句読点と括弧を前後から引き離さない", () => {
  const title = "「明日はどうする？」と聞かれたとき、私が考えていたこと。";
  const { lines } = layoutPostTitle({ title });
  expect(lines.join("")).toBe(title);
  for (const line of lines) expect(line).not.toMatch(/^[、。！？」]|「$/);
});
it.each(["W", "漢", "🧑🏽‍💻", "は\u3099"])("長い題名の末尾の %s を途中で切らない", (char) => {
  const { lines, fontSize } = layoutPostTitle({ title: char.repeat(112) });
  expect(lines.join("")).toBe(`${char.repeat(90)}…`);
  expect(lines).toHaveLength(5);
  expect(fontSize).toBeGreaterThanOrEqual(40);
  for (const line of lines) expect(line.replace("…", "").replaceAll(char, "")).toBe("");
});
