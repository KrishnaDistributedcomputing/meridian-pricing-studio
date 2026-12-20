import { queryPrices } from "@/lib/azure/client";
import { REGIONS } from "@/lib/azure/regions";
import { escapeOData } from "@/lib/azure/url";
import { aiMeterNames, perMillion } from "@/lib/ai/cost";
import { clientKey, rateLimit } from "@/lib/auth";
import { CURRENCIES, type CurrencyCode } from "@/lib/pricing/types";
import { json, param } from "@/app/api/_shared/http";

/** Token prices per million for the AI cost engine's models, in one lookup. */
export async function aiPrices(request: Request) {
  if (!(await rateLimit(`ai-prices:${clientKey(request)}`, 30, 60))) return json({ error: "Too many price lookups. Wait a minute." }, 429);
  const region = param(request, "region") || "eastus";
  const currency = param(request, "currency") || "USD";
  if (!REGIONS.some((item) => item.id === region)) return json({ error: "Choose a listed region." }, 400);
  if (!CURRENCIES.includes(currency as CurrencyCode)) return json({ error: "Choose a listed currency." }, 400);
  try {
    const names = aiMeterNames();
    // The price service refuses long filters, so ask for a few meters at a time.
    const chunks: string[][] = [];
    for (let index = 0; index < names.length; index += 6) chunks.push(names.slice(index, index + 6));
    const results = await Promise.all(
      chunks.map((chunk) =>
        queryPrices({
          filter: `serviceName eq 'Foundry Models' and armRegionName eq '${escapeOData(region)}' and (${chunk.map((name) => `meterName eq '${escapeOData(name)}'`).join(" or ")})`,
          currency,
          maxPages: 1,
          ttlMs: 24 * 60 * 60 * 1000,
        }),
      ),
    );
    const rates: Record<string, number> = {};
    for (const item of results.flatMap((result) => result.items)) {
      if (item.tierMinimumUnits > 0 || item.type && item.type !== "Consumption") continue;
      rates[item.meterName] = perMillion(item.retailPrice, item.unitOfMeasure);
    }
    const result = { fetchedAt: results.map((entry) => entry.fetchedAt).sort()[0], source: results.some((entry) => entry.source === "stale") ? "stale" : results[0]?.source };
    return json({ rates, region, currency, fetchedAt: result.fetchedAt, source: result.source }, 200, { "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Microsoft's price list did not answer." }, 502);
  }
}
