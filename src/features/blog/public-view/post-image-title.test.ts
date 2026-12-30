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

it("行の長さが偏ってもカタカナの複合語をまとめる", () => {
  const { lines, fontSize } = layoutPostTitle({ title: "2026年のベストバイ・バッドバイ" });
  expect(lines).toEqual(["2026年の", "ベストバイ・バッドバイ"]);
  expect(fontSize).toBeGreaterThanOrEqual(80);
  expect(fontSize * lines[1].length).toBeLessThanOrEqual(1024);
});

it.each([
  "旅行先で「コーヒー・紅茶」を飲み比べてみた",
  "新しいキーボードとマウスを使ってみました。",
  "2026年にTypeScriptとNext.jsで作ったWebアプリの話",
])("助詞や記号を前後の語から離さない（%s）", (title) => {
  const { lines } = layoutPostTitle({ title });
  expect(lines.join("")).toBe(title);
  for (const line of lines) expect(line).not.toMatch(/^[・、。！？」をはがにでとのへもー]|[「・]$/);
});

it("英数字の製品名を一行に収まる長さなら分割しない", () => {
  const { lines } = layoutPostTitle({ title: "自宅のネットワークをWiFi7対応にしてみた" });
  expect(lines.some((line) => line.includes("WiFi7"))).toBe(true);
});

it("長いカタカナ語は文字を失わず読める大きさで折り返す", () => {
  const title = "カタカナ".repeat(18);
  const { lines, fontSize } = layoutPostTitle({ title });
  expect(lines.join("")).toBe(title);
  expect(fontSize).toBeGreaterThanOrEqual(40);
  for (const line of lines) expect(line.length * fontSize).toBeLessThanOrEqual(1024);
});

it("短い前置きに長い英単語が続いても文字を縮めすぎない", () => {
  const title = `機材の${"W".repeat(85)}`;
  const { lines, fontSize } = layoutPostTitle({ title });
  expect(lines.join("")).toBe(title);
  expect(fontSize).toBeGreaterThanOrEqual(40);
});

it("辞書が分割する別の複合語も一行に収める", () => {
  expect(layoutPostTitle({ title: "初めてのクラウドファンディング" }).lines).toEqual([
    "初めての",
    "クラウドファンディング",
  ]);
});
