import { Catalog } from "@/components/catalog";
import { pageMeta } from "@/lib/agent/site";
import { CATALOG_DESCRIPTION, CATALOG_PATH, CATALOG_TITLE } from "@/lib/catalog-links";

// Keep page HTML fresh independently of the cache for Azure retail meters.
export const dynamic = "force-dynamic";

export const metadata = pageMeta({
  path: CATALOG_PATH,
  title: CATALOG_TITLE + " — Meridian",
  description: CATALOG_DESCRIPTION,
});

export default function CatalogPage() {
  return <Catalog />;
}
