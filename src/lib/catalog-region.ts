import { resolveRegionQuery } from "./azure/service-match";
import { CURRENCIES } from "./pricing/types";

export const ALL_REGIONS = "all";
export const CATALOG_REGION_KEY = "meridian.catalog.region";

// All regions is a browsing mode. Global is a separate Azure billing location.
// Only a missing URL parameter can inherit the last explicit choice.
export function catalogRegion(requested: string | null, preferred: string | null = null) {
  const raw = requested ?? preferred;
  const id = resolveRegionQuery(raw);
  return {
    id: id ?? ALL_REGIONS,
    invalid: requested !== null && requested.toLowerCase() !== ALL_REGIONS && !id,
  };
}

export function catalogRatesPath(service: string, region: string, currency: string, product = "") {
  if (!service || resolveRegionQuery(region) !== region || !CURRENCIES.some(code => code === currency)) return null;
  const params = new URLSearchParams({service, region, currency});
  if (product) params.set("product", product);
  return "/api/catalog/rates?" + params.toString();
}

export function catalogVmPath(sku: string, region: string, currency: string) {
  const params = new URLSearchParams();
  if (region !== ALL_REGIONS && resolveRegionQuery(region) === region) params.set("region", region);
  if (currency) params.set("currency", currency);
  return "/vm/" + encodeURIComponent(sku) + (params.size ? "?" + params.toString() : "");
}
