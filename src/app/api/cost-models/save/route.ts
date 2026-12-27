import { recordActivity } from "@/lib/activity";
import { assertSameOrigin, rateLimit, userFromRequest } from "@/lib/auth";
import { withLivePrices } from "@/lib/azure/client";
import { priceModel } from "@/lib/cost-models/pricing";
import { checkPermission } from "@/lib/rbac";
import { RETAIL_LIMITS } from "@/lib/retail-limit";
import { createSheet } from "@/lib/sheets";
import { runInOrg } from "@/lib/tenant";
import { failure, readInput, respond, unavailable } from "../shared";

export const runtime = "nodejs";
// Leave 15 seconds after the retail deadline for validation and persistence.
export const maxDuration = 90;

export async function POST(request: Request) {
  try { assertSameOrigin(request); } catch { return respond({ error: "Start this action in Meridian." }, 403); }
  try {
    const user = await userFromRequest(request);
    if (!user) return respond({ error: "Sign in to save this quote." }, 401);
    const org = user.orgId;
    if (!org) return respond({ error: "Select an organization first." }, 403);
    return await runInOrg(org, async () => {
      if (!(await checkPermission(user.id, "sheets:create", { resourceType: "workspace" }))) {
        return respond({ error: "You do not have permission to save a quote." }, 403);
      }
      const limit = RETAIL_LIMITS.quote;
      if (!(await rateLimit(`retail:quote:${user.id}`, limit.limit, limit.windowSec))) return respond({ error: limit.message }, 429);
      const { model, values, input, currency } = await readInput(request, ["name", "expected"]);
      const name = typeof input.name === "string" ? input.name.trim() : "";
      if (!name || name.length > 140 || /[\u0000-\u001f\u007f]/.test(name) ||
          typeof input.expected !== "string" || !input.expected.trim() || input.expected.length > 256) {
        return respond({ error: "Name your quote and review its prices before saving." }, 400);
      }

      const result = await withLivePrices(() => priceModel(model, values, name, currency), 75_000).catch(() => null);
      if (!result) return respond({ error: unavailable }, 503);
      if (result.quote.fingerprint !== input.expected) {
        return respond({ error: "Azure prices changed. Review the updated quote before saving.", quote: result.quote }, 409);
      }

      const sheet = await createSheet(user, result.document);
      await recordActivity(org, user.id, {
        area: "sheets", action: "created sheet from a template", resourceType: "sheet", resourceId: sheet.id,
      }, sheet.name).catch(() => console.error("Unable to record the new cost model sheet in activity."));
      return respond({ sheetId: sheet.id }, 201);
    });
  } catch (error) {
    return failure(error, "Could not confirm the save. Check Overview for your quote before trying again.");
  }
}
