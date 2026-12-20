import { Suspense } from "react";
import { Catalog } from "@/components/catalog";
import { pageMeta } from "@/lib/agent/site";

export const metadata = pageMeta({
  path: "/catalog",
  title: "Azure service pricing catalog — Meridian",
  description: "Search Azure services and VM sizes by name, region and currency. Review unit prices, billing tiers and meter details from the Azure Retail Prices API.",
});

export default function CatalogPage() {
  return (
    <Suspense fallback={<div className="page"><h1>Azure service pricing catalog</h1>
      <p>Search by Azure service or VM size and choose a region and currency to see retail prices. Check the unit and billing tier before multiplying by usage.</p>
      <a href="/guide">How Azure pricing works</a>
    </div>}>
      <Catalog />
    </Suspense>
  );
}
