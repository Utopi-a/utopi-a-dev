import type { MetadataRoute } from "next";
import { siteMetadataConfig } from "@/features/portfolio/site-metadata";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: ["/lab/blog", "/api/"] },
    sitemap: `${siteMetadataConfig.siteUrl}/sitemap.xml`,
  };
}
