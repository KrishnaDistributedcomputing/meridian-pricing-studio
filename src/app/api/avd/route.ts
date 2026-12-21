import { assertSameOrigin, clientKey, rateLimit } from "@/lib/auth";
import { AvdPriceError, avdRetail, DEFAULT_AVD_REGION, isAvdRegion } from "@/lib/avd/retail";
import { withLivePrices } from "@/lib/azure/client";
import { RETAIL_LIMITS } from "@/lib/retail-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

const pending = new Map<string, ReturnType<typeof avdRetail>>();
function lookup(region: string) {
  const existing = pending.get(region);
  if (existing) return existing;
  const work = avdRetail(region).finally(() => pending.delete(region));
  pending.set(region, work);
  return work;
}

const respond = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

async function prices(request: Request, refresh: boolean) {
  const params = new URL(request.url).searchParams;
  const region = params.get("region") ?? DEFAULT_AVD_REGION;
  if (params.size > 1 || (params.size === 1 && !params.has("region")) || !isAvdRegion(region)) {
    return respond({ error: "Choose one supported Azure region for AVD." }, 400);
  }
  if (refresh) {
    try { assertSameOrigin(request); }
    catch { return respond({ region, error: "Refresh prices from Meridian." }, 403); }
  }
  try {
    const limit = refresh ? RETAIL_LIMITS.quote : RETAIL_LIMITS.lookup;
    if (!(await rateLimit("avd:" + (refresh ? "refresh:" : "lookup:") + clientKey(request), limit.limit, limit.windowSec))) {
      return respond({ region, error: limit.message }, 429);
    }
    const card = await (refresh ? withLivePrices(() => avdRetail(region)) : lookup(region));
    return respond(card);
  } catch (reason) {
    const error = reason instanceof AvdPriceError ? reason.message : "The Azure CAD rate card is unavailable. Try refreshing.";
    return respond({ region, error }, 503);
  }
}
export function GET(request: Request) { return prices(request, false); }
export function POST(request: Request) { return prices(request, true); }
