import type { MetadataRoute } from "next";
import { sitemapEntries } from "@/lib/agent/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapEntries();
}
