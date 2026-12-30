import { blogStudioPwa } from "@/features/blog/studio/blog-studio-pwa";
import { siteMetadataConfig } from "@/features/portfolio/site-metadata";

export function GET() {
  const { icons, backgroundColor, themeColorLight } = siteMetadataConfig;

  return Response.json(
    {
      id: "/lab/blog/",
      name: blogStudioPwa.name,
      short_name: blogStudioPwa.name,
      description: "短文を書いて公開",
      start_url: "/lab/blog/manage?compose=1",
      scope: "/lab/blog/",
      display: "standalone",
      lang: "ja",
      dir: "ltr",
      background_color: backgroundColor,
      theme_color: themeColorLight,
      icons: [
        { src: icons.icon192, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: icons.icon512, sizes: "512x512", type: "image/png", purpose: "any" },
        { src: icons.icon512, sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    {
      headers: {
        "Content-Type": "application/manifest+json",
        "Cache-Control": "public, max-age=0, must-revalidate",
      },
    },
  );
}
