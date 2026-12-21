import { retailFailureMessage } from "@/lib/azure/client";
import { REGIONS } from "@/lib/azure/regions";
import { searchMetersWithAge } from "@/lib/azure/resolve";
import { catalogRows } from "@/lib/azure/catalog-rows";
import { clientKey, rateLimit } from "@/lib/auth";
import { CURRENCIES, type CurrencyCode } from "@/lib/pricing/types";
import { RETAIL_LIMITS, type RetailAction } from "@/lib/retail-limit";
import { json, param } from "./http";

export async function guardRetail(userId: string, kind: RetailAction) {
  const spec = RETAIL_LIMITS[kind];
  if (!(await rateLimit(`retail:${kind}:${userId}`, spec.limit, spec.windowSec))) {
    const error = new Error(spec.message);
    (error as Error & { status: number }).status = 429;
    throw error;
  }
}

export async function catalogRates(request: Request) {
  if (!(await rateLimit(`catalog-rates:${clientKey(request)}`, 30, 60))) {
    return json({ error: "Too many price lookups. Wait a minute." }, 429);
  }
  const service = param(request, "service");
  const query = param(request, "q");
  const product = param(request, "product");
  const region = param(request, "region").toLowerCase();
  const currency = param(request, "currency") || "USD";
  if (service.length < 2 && query.length < 2) return json({ items: [] });
  if (region && !REGIONS.some((item) => item.id === region)) return json({ error: "Choose a listed region." }, 400);
  if (!CURRENCIES.includes(currency as CurrencyCode)) return json({ error: "Choose a listed currency." }, 400);
  try {
    const scope = { serviceName: service, productName: product, query, currency };
    const lookup = await searchMetersWithAge({ ...scope, region });
    const rows = catalogRows(lookup.items);
    // Public list prices: let the CDN keep an answer for an hour and serve it stale while it refreshes.
    const cached = { "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" };
    const age = { fetchedAt: lookup.fetchedAt, source: lookup.source };
    if (rows.length || !region || !service) return json({ items: rows, ...age }, 200, cached);
    // Suggest only locations with usable PAYG rates for this exact selection.
    // A sovereign cloud or an unlisted region is not evidence of Global billing.
    const anywhere = await searchMetersWithAge(scope).then(result => result.items).catch(() => []);
    const found = new Set(catalogRows(anywhere, anywhere.length).map(row => row.armRegionName?.trim().toLowerCase()));
    const regions = REGIONS.map(item => item.id).filter(id => id !== region && id !== "global" && found.has(id)).slice(0, 12);
    return json({ items: rows, regions, global: region !== "global" && found.has("global"), ...age }, 200, cached);
  } catch (error) {
    return json({ error: retailFailureMessage(error) }, 502);
  }
}
