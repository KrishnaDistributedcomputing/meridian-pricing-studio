import { assertSameOrigin, rateLimit, userFromRequest } from "@/lib/auth";
import { withLivePrices } from "@/lib/azure/client";
import { BodyError, readBoundedJson } from "@/lib/bounded-body";
import { quoteBatch, readBatch } from "@/lib/calculator/quote";
import { RateError } from "@/lib/calculator/types";
import { RETAIL_LIMITS } from "@/lib/retail-limit";
import { runInOrg } from "@/lib/tenant";

export const runtime = "nodejs";
export const maxDuration = 60;
const MAX_BYTES = 64_000;

function respond(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return respond({ error: "Start the price lookup in Meridian." }, 403);
  }
  try {
    const user = await userFromRequest(request);
    if (!user) return respond({ error: "Sign in required." }, 401);
    if (!user.orgId) return respond({ error: "Select an organization first." }, 403);
    const rule = RETAIL_LIMITS.quote;
    if (!(await rateLimit(`retail:quote:${user.id}`, rule.limit, rule.windowSec))) return respond({ error: rule.message }, 429);
    const batch = readBatch(await readBoundedJson(request, MAX_BYTES));
    const price = () => quoteBatch(batch);
    const results = await runInOrg(user.orgId, () => batch.refresh ? withLivePrices(price) : price());
    return respond({ results });
  } catch (error) {
    if (error instanceof BodyError) return respond({ error: error.message }, error.status);
    if (error instanceof RateError) return respond({ error: error.message }, 400);
    return respond({ error: "Azure pricing is temporarily unavailable." }, 503);
  }
}
