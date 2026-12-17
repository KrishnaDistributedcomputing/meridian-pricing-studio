import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/agent/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/studio", "/sheets", "/settings", "/catalog", "/teams", "/estimates", "/admin", "/api/", "/s/"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
