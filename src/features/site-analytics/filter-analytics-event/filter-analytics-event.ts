import type { BeforeSendEvent } from "@vercel/analytics/next";
import { stripUrlQueryAndHash } from "../strip-url-query-and-hash/strip-url-query-and-hash";

/** null を返した計測は送られない。ブログの管理画面は、パスに下書きの ID が入るので送らない。 */
export function filterAnalyticsEvent({
  event,
}: {
  event: BeforeSendEvent;
}): BeforeSendEvent | null {
  const { pathname } = new URL(event.url);
  if (pathname === "/lab/blog" || pathname.startsWith("/lab/blog/")) return null;
  return stripUrlQueryAndHash({ event });
}
