import { withActivity } from "@/lib/activity";
import { quoteInput } from "@/lib/ai/quote-input";
import { aiWorkbook, priceAiQuote } from "@/lib/ai/saved-quote";
import { assertSameOrigin, rateLimit, userFromRequest } from "@/lib/auth";
import { withLivePrices } from "@/lib/azure/client";
import { BodyError, readBoundedJson } from "@/lib/bounded-body";
import { appDb } from "@/lib/estimates/app-db";
import { XLSX_MIME } from "@/lib/estimates/parser";
import { saveSingle } from "@/lib/estimates/store";
import { checkPermission } from "@/lib/rbac";
import { RETAIL_LIMITS } from "@/lib/retail-limit";
import { runInOrg } from "@/lib/tenant";

export const runtime = "nodejs";
export const maxDuration = 60;

function respond(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
}

export async function POST(request: Request) {
  try { assertSameOrigin(request); } catch { return respond({ error: "Start this action in Meridian." }, 403); }
  try {
    const user = await userFromRequest(request);
    if (!user) return respond({ error: "Sign in to save this quote." }, 401);
    if (!user.orgId) return respond({ error: "Select an organization first." }, 403);
    return await runInOrg(user.orgId, async () => {
      if (!(await checkPermission(user.id, "sheets:create", { resourceType: "workspace" }))) {
        return respond({ error: "You do not have permission to create a saved estimate." }, 403);
      }
      const limit = RETAIL_LIMITS.quote;
      if (!(await rateLimit(`retail:quote:${user.id}`, limit.limit, limit.windowSec))) return respond({ error: limit.message }, 429);
      const body = await readBoundedJson(request, 8192) as { name?: string; input?: unknown; expected?: Record<string, string> } | null;
      const name = typeof body?.name === "string" ? body.name.trim() : "";
      const input = quoteInput(body?.input);
      const expected = body?.expected;
      if (!name || name.length > 140 || /[\u0000-\u001f]/.test(name) || !input || !expected) {
        return respond({ error: "Check the quote name and workload settings." }, 400);
      }
      const quote = await withLivePrices(() => priceAiQuote(input, name)).catch(() => null);
      if (!quote) return respond({ error: "Current Azure token prices could not be verified. Try again later." }, 503);
      if (Object.entries(quote.amounts).some(([key, value]) => expected[key] !== value)) {
        return respond({ error: "Azure rates changed. Review the updated amounts before saving.", prices: quote.prices }, 409);
      }
      const bytes = await aiWorkbook(quote);
      return withActivity("estimates", request, [], user, async () => {
        const result = await saveSingle(appDb(), user.id, {
          estimate: quote.estimate, negotiated: (input.discountPct ?? 0) > 0, bytes, mimeType: XLSX_MIME, fileName: "Meridian-AI-quote.xlsx",
        });
        return result.ok
          ? respond({ ...result, version: 1, region: input.region, currency: quote.estimate.currency, amounts: quote.amounts }, 201)
          : respond({ error: result.error }, 400);
      });
    });
  } catch (error) {
    if (error instanceof BodyError) return respond({ error: error.message }, error.status);
    return respond({ error: "The quote could not be saved. Check Calculator estimates before retrying." }, 500);
  }
}
