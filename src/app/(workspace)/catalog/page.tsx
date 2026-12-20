import { Suspense } from "react";
import { Catalog } from "@/components/catalog";
import { pageMeta } from "@/lib/agent/site";

export const metadata = pageMeta({
  path: "/catalog",
  title: "Azure Pricing by Service — Meridian",
  description: "Search Azure services and VM sizes by name, region and currency. Review unit prices, billing tiers and meter details from the Azure Retail Prices API.",
});

export default function CatalogPage() {
  return (
    <Suspense fallback={<div className="page"><h1>Azure Pricing by Service</h1>
      <p>Choose a service, region and currency to see Microsoft’s list prices. Compare available reservations and savings plans, add a service to an estimate or request capacity for a VM size.</p>
      <a href="/guide">How Azure pricing works</a>
    </div>}>
      <Catalog />
    </Suspense>
  );
}
