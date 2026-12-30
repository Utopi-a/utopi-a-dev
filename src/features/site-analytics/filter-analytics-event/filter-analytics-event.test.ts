import { describe, expect, it } from "vitest";
import { filterAnalyticsEvent } from "./filter-analytics-event";

function filterPath(path: string) {
  return filterAnalyticsEvent({ event: { type: "pageview", url: `https://utopi-a.dev${path}` } });
}

describe("filterAnalyticsEvent", () => {
  it.each([
    "/lab/blog",
    "/lab/blog/manage/0b8f?tab=diff",
    "/lab/blog/products",
  ])("ブログの管理画面 %s を送らない", (path) => {
    expect(filterPath(path)).toBeNull();
  });

  it.each([
    ["/blog/first-post?q=a#top", "https://utopi-a.dev/blog/first-post"],
    ["/lab/blogger", "https://utopi-a.dev/lab/blogger"],
    ["/lab/studio", "https://utopi-a.dev/lab/studio"],
  ])("%s はクエリとハッシュを除いて送る", (path, url) => {
    expect(filterPath(path)).toEqual({ type: "pageview", url });
  });
});
