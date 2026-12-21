import { tokenPrices } from "@/lib/ai/token-prices";
import { REGIONS } from "@/lib/azure/regions";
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
    const result = await tokenPrices(region, currency);
    return json(result, 200, { "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400" });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Microsoft's price list did not answer." }, 502);
  }
}
