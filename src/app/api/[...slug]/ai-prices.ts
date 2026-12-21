import { tokenPrices } from "@/lib/ai/token-prices";
import { REGIONS } from "@/lib/azure/regions";
import { clientKey, rateLimit } from "@/lib/auth";
import { retailRetrySeconds, withLivePrices } from "@/lib/azure/client";
import { RETAIL_LIMITS } from "@/lib/retail-limit";
import { CURRENCIES, type CurrencyCode } from "@/lib/pricing/types";
import { json, param } from "@/app/api/_shared/http";

/** Token prices per million for the AI cost engine's models, in one lookup. */
export async function aiPrices(request: Request) {
  // POSTs reach here through handleRequest's same-origin check. A manual
  // refresh bypasses both the shared retail cache and the response cache.
  const refresh = request.method === "POST";
  const limit = refresh ? RETAIL_LIMITS.quote : { limit: 30, windowSec: 60 };
  if (!(await rateLimit(`ai-prices:${refresh ? "refresh:" : ""}${clientKey(request)}`, limit.limit, limit.windowSec))) {
    return json({ error: "Too many price lookups. Wait a minute." }, 429);
  }
  if (refresh) {
    const params = new URL(request.url).searchParams;
    if (params.size !== 2 || !param(request, "region") || !param(request, "currency")) {
      return json({ error: "Choose a region and currency." }, 400);
    }
  }
  const region = param(request, "region") || "eastus";
  const currency = param(request, "currency") || "USD";
  if (!REGIONS.some((item) => item.id === region && item.id !== "global")) return json({ error: "Choose a listed region." }, 400);
  if (!CURRENCIES.includes(currency as CurrencyCode)) return json({ error: "Choose a listed currency." }, 400);
  try {
    if (refresh) {
      const result = await withLivePrices(() => tokenPrices(region, currency));
      if (result.source !== "live") return json({ error: "Azure could not verify current token rates." }, 503);
      return json(result);
    }
    const result = await tokenPrices(region, currency);
    return json(result, 200, { "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" });
  } catch (error) {
    const retry = retailRetrySeconds(error);
    if (retry) {
      return json({ error: `Azure price requests are temporarily limited. Try again in ${retry} ${retry === 1 ? "second" : "seconds"}.` },
        429, { "retry-after": String(retry) });
    }
    return json({ error: error instanceof Error ? error.message : "Microsoft's price list did not answer." }, 502);
  }
}
