import { assertSameOrigin, clientKey, rateLimit } from "@/lib/auth";
import { avdRetail } from "@/lib/avd/retail";
import { withLivePrices } from "@/lib/azure/client";
import { RETAIL_LIMITS } from "@/lib/retail-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

let pending: ReturnType<typeof avdRetail> | undefined;
async function prices(request: Request, refresh: boolean) {
  if (refresh) {
    try { assertSameOrigin(request); }
    catch { return Response.json({ error: "Refresh prices from Meridian." }, { status: 403 }); }
  }
  try {
    const limit = refresh ? RETAIL_LIMITS.quote : RETAIL_LIMITS.lookup;
    if (!(await rateLimit("avd:" + (refresh ? "refresh:" : "lookup:") + clientKey(request), limit.limit, limit.windowSec))) {
      return Response.json({ error: limit.message }, { status: 429 });
    }
    const card = await (refresh ? withLivePrices(avdRetail) : pending ??= avdRetail().finally(() => { pending = undefined; }));
    return Response.json(card, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ error: "The complete Azure CAD rate card is unavailable." }, { status: 503 });
  }
}
export function GET(request: Request) { return prices(request, false); }
export function POST(request: Request) { return prices(request, true); }
