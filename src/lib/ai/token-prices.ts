import "server-only";

import { queryPrices } from "../azure/client";
import { escapeOData } from "../azure/url";
import { aiMeterNames, perMillion, type TokenRates } from "./cost";

/** Public comparisons and private quotes use the same regional, per-million rate selection. */
export async function tokenPrices(region: string, currency: string, names = aiMeterNames()) {
  // The price service refuses long filters, so ask for a few meters at a time.
  const chunks: string[][] = [];
  for (let index = 0; index < names.length; index += 6) chunks.push(names.slice(index, index + 6));
  const results = await Promise.all(chunks.map((chunk) => queryPrices({
    filter: `serviceName eq 'Foundry Models' and armRegionName eq '${escapeOData(region)}' and (${chunk.map((name) => `meterName eq '${escapeOData(name)}'`).join(" or ")})`,
    currency,
    maxPages: 1,
    ttlMs: 24 * 60 * 60 * 1000,
  })));
  const rates: TokenRates = {};
  const ambiguous = new Set<string>();
  for (const item of results.flatMap((result) => result.items)) {
    if (item.tierMinimumUnits !== 0 || item.type !== "Consumption" || item.serviceName !== "Foundry Models" ||
        item.currencyCode !== currency || item.armRegionName !== region || !names.includes(item.meterName) ||
        !/^(1K|1M|1000|1000000)$/i.test(item.unitOfMeasure?.trim())) continue;
    // Reject null before unit conversion, which would coerce a missing 1K price to zero.
    if (!Number.isFinite(item.retailPrice)) continue;
    const price = perMillion(item.retailPrice, item.unitOfMeasure);
    if (!Number.isFinite(price) || price < 0) continue;
    if (Object.hasOwn(rates, item.meterName) && rates[item.meterName] !== price) ambiguous.add(item.meterName);
    rates[item.meterName] = price;
  }
  for (const key of ambiguous) delete rates[key];
  const source = results.some((entry) => entry.source === "stale") ? "stale"
    : results.some((entry) => entry.source === "cache") ? "cache" : "live";
  return { rates, region, currency, fetchedAt: results.map((entry) => entry.fetchedAt).sort()[0], source };
}
