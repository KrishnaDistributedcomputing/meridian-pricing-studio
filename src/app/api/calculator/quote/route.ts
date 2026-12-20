import { assertSameOrigin, rateLimit, userFromRequest } from "@/lib/auth";
import { quoteBatch, readBatch } from "@/lib/calculator/quote";
import { RateError } from "@/lib/calculator/types";
import { RETAIL_LIMITS } from "@/lib/retail-limit";
import { runInOrg } from "@/lib/tenant";

export const runtime = "nodejs";
export const maxDuration = 60;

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
    const limit = 64000;
    if (Number(request.headers.get("content-length")) > limit) return respond({ error: "Request too large." }, 413);
    const body = await request.text();
    if (body.length > limit) return respond({ error: "Request too large." }, 413);
    const batch = readBatch(JSON.parse(body));
    const results = await runInOrg(user.orgId, () => quoteBatch(batch));
    return respond({ results });
  } catch (error) {
    if (error instanceof RateError) return respond({ error: error.message }, 400);
    if (error instanceof SyntaxError) return respond({ error: "Send valid JSON." }, 400);
    return respond({ error: "Azure pricing is temporarily unavailable." }, 503);
  }
}
