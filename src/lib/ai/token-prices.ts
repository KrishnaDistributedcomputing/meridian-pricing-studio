import "server-only";

import { queryPrices } from "../azure/client";
import { escapeOData } from "../azure/url";
import { aiMeterNames, perMillion, type TokenRates } from "./cost";

/** Public comparisons and private quotes use the same regional, per-million rate selection. */
export async function tokenPrices(region: string, currency: string, names = aiMeterNames(), query = queryPrices) {
  // A quote needs at most seven exact meters. The full comparison exceeds
  // Azure's filter length limit. Fetch the Global products together, then
  // enforce exact meter membership below to avoid parallel rate-limit bursts.
  const comparison = names.length > 7;
  const scope = comparison
    ? "(productName eq 'Azure OpenAI GPT5' or productName eq 'Azure OpenAI' or productName eq 'Azure OpenAI Reasoning')" +
      " and (contains(meterName,' Gl') or contains(meterName,'glbl'))"
    : `(${names.map((name) => `meterName eq '${escapeOData(name)}'`).join(" or ")})`;
  const result = await query({
    filter: `serviceName eq 'Foundry Models' and armRegionName eq '${escapeOData(region)}' and ${scope}`,
    currency,
    maxPages: comparison ? 2 : 1,
    ttlMs: 24 * 60 * 60 * 1000,
  });
  const rates: TokenRates = {};
  const ambiguous = new Set<string>();
  for (const item of result.items) {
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
  return { rates, region, currency, fetchedAt: result.fetchedAt, source: result.source };
}
