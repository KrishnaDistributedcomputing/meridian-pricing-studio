import type { MetadataRoute } from "next";
import { PRIVATE_PREFIXES, SITE_URL } from "@/lib/agent/site";

export default function robots(): MetadataRoute.Robots {
  return {
    // Explicit search agents inherit the same exclusions as the wildcard group.
    rules: ["*", "OAI-SearchBot"].map(userAgent => ({
      userAgent, allow: "/", disallow: PRIVATE_PREFIXES,
    })),
    sitemap: SITE_URL + "/sitemap.xml",
    host: SITE_URL,
  };
}
