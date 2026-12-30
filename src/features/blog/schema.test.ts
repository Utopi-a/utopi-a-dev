import { describe, expect, it } from "vitest";
import { blogContentSchema, blogSlugSchema } from "./schema";

describe("blogContentSchema", () => {
  it("題名の無い短文を受け付け、重複したタグをまとめる", () => {
    const result = blogContentSchema.parse({
      title: "",
      excerpt: "",
      body: "短文",
      tags: ["充電", " 充電 "],
    });
    expect(result).toEqual({ title: "", excerpt: "", body: "短文", tags: ["充電"] });
  });
});

describe("blogSlugSchema", () => {
  it.each(["Hello World", "../etc", "a--b", ""])("URL に使えない %s を断る", (slug) => {
    expect(blogSlugSchema.safeParse(slug).success).toBe(false);
  });
});
