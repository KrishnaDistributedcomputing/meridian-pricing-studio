import { resolveRegionQuery } from "@/lib/azure/service-match";
import { CURRENCIES } from "@/lib/pricing/types";

export type VmMarket = { region: string; currency: string };
export type VmQuery = { region?: string | string[] | null; currency?: string | string[] | null };

// Only an omitted region gets a default. A bad, ambiguous or global link
// requires an explicit choice before we can look up or save a VM price.
export function vmMarket(query: VmQuery = {}): VmMarket {
  const id = query.region == null ? "canadacentral" : resolveRegionQuery(typeof query.region === "string" ? query.region : null);
  const currency = typeof query.currency === "string" ? query.currency.toUpperCase() : "";
  return {
    region: id && id !== "global" ? id : "",
    currency: CURRENCIES.find(code => code === currency) ?? "USD",
  };
}

export function vmQuery({ region, currency }: VmMarket) {
  return "?" + new URLSearchParams({ region, currency }).toString();
}
