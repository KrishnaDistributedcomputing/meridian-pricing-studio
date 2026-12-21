import { resolveRegionQuery } from "@/lib/azure/service-match";
import { CURRENCIES, HOURS_PER_YEAR, HOURS_PER_THREE_YEARS, type PriceBook } from "@/lib/pricing/types";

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

// A missing currency must survive redirects until the signed-in profile loads.
export function vmRouteMarket(query: VmQuery): VmMarket {
  const market = vmMarket(query);
  return query.currency == null ? { ...market, currency: "" } : market;
}

export function vmQuery({ region, currency }: VmMarket) {
  const params = new URLSearchParams({ region });
  if (currency) params.set("currency", currency);
  return "?" + params.toString();
}

export type VmRates = Pick<PriceBook, "payg" | "spot" | "low" | "sp1" | "sp3" | "ri1" | "ri3" | "commitmentLicenseHourly">;

export function medianRate(sorted: number[]) {
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** At continuous utilization the Windows fee applies to each committed hour. */
export function vmHourlyRate(rates: VmRates, tier: string, model: string): number | null {
  if (tier === "spot") return rates.spot ?? null;
  if (tier === "low") return rates.low ?? null;
  const license = rates.commitmentLicenseHourly ?? 0;
  switch (model) {
    case "sp-1": return rates.sp1 == null ? null : rates.sp1 + license;
    case "sp-3": return rates.sp3 == null ? null : rates.sp3 + license;
    case "ri-1": return rates.ri1 == null ? null : rates.ri1 / HOURS_PER_YEAR + license;
    case "ri-3": return rates.ri3 == null ? null : rates.ri3 / HOURS_PER_THREE_YEARS + license;
    case "payg": return rates.payg ?? null;
    default: return null;
  }
}
