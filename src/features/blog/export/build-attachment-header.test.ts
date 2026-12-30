import { describe, expect, it } from "vitest";
import { buildAttachmentHeader } from "./build-attachment-header";

function readFileName(header: string) {
  // Headers に入れられない値なら、ここで例外になる
  const value = new Headers({ "Content-Disposition": header }).get("Content-Disposition") ?? "";
  return decodeURIComponent(value.split("filename*=UTF-8''")[1]);
}

describe("buildAttachmentHeader", () => {
  it("日本語の題名と ASCII の代わりの名前を両方入れる", () => {
    const header = buildAttachmentHeader({ name: "散歩の記録", asciiName: "p1", extension: "md" });
    expect(header).toContain('attachment; filename="p1.md";');
    expect(readFileName(header)).toBe("散歩の記録.md");
  });

  it("改行・引用符・パスの区切りで header やファイル名を壊さない", () => {
    const header = buildAttachmentHeader({
      name: 'a\r\nX-Evil: 1"/../b (1)*',
      asciiName: "p1",
      extension: "md",
    });
    expect(readFileName(header)).toBe("a--X-Evil- 1--..-b (1)-.md");
  });

  it("長い題名は文字の途中で切らずに短くする", () => {
    const header = buildAttachmentHeader({
      name: "𠮷".repeat(200),
      asciiName: "p1",
      extension: "md",
    });
    expect(readFileName(header)).toBe(`${"𠮷".repeat(60)}.md`);
  });

  it("題名が空なら代わりの名前を使う", () => {
    expect(
      readFileName(buildAttachmentHeader({ name: " ", asciiName: "p1", extension: "md" })),
    ).toBe("p1.md");
  });
});
