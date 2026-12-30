"use client";

import { Analytics } from "@vercel/analytics/next";
import { filterAnalyticsEvent } from "./filter-analytics-event/filter-analytics-event";

export function SiteAnalytics() {
  return <Analytics beforeSend={(event) => filterAnalyticsEvent({ event })} />;
}
