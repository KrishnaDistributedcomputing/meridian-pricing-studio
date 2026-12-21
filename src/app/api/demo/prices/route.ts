import { assertSameOrigin, clientKey, rateLimit } from "@/lib/auth";
import { withLivePrices } from "@/lib/azure/client";
import { demoPrices } from "@/lib/demo-prices";
import { RETAIL_LIMITS } from "@/lib/retail-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

const respond = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

// The demo has a fixed, public basket. Share concurrent lookups without
// allowing a manual refresh to join a cached read.
const pending = new Map<boolean, ReturnType<typeof demoPrices>>();

async function lookup(request: Request, refresh: boolean) {
  if (new URL(request.url).search) return respond({ error: "The demo uses fixed Azure meters." }, 400);
  try {
    const limit = refresh ? RETAIL_LIMITS.quote : RETAIL_LIMITS.lookup;
    const key = "demo:" + (refresh ? "refresh:" : "lookup:") + clientKey(request);
    if (!await rateLimit(key, limit.limit, limit.windowSec)) return respond({ error: limit.message }, 429);
    let work = pending.get(refresh);
    if (!work) {
      work = (refresh ? withLivePrices(demoPrices) : demoPrices()).finally(() => pending.delete(refresh));
      pending.set(refresh, work);
    }
    const rates = await work;
    if (refresh && rates.source !== "live") throw new Error("Refresh did not verify every meter.");
    return respond(rates);
  } catch {
    return respond({ error: "Unable to verify all Azure prices for the demo. Try again shortly." }, 503);
  }
}

export function GET(request: Request) {
  return lookup(request, false);
}

export function POST(request: Request) {
  try { assertSameOrigin(request); }
  catch { return respond({ error: "Refresh prices from Meridian." }, 403); }
  return lookup(request, true);
}
