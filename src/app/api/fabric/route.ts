import { recordActivity } from "@/lib/activity";
import { assertSameOrigin, clientKey, rateLimit, userFromRequest } from "@/lib/auth";
import { withLivePrices } from "@/lib/azure/client";
import { BodyError, readBoundedJson } from "@/lib/bounded-body";
import { fabricAccess, isFabricCurrency, isFabricRegion, missingProPrice, validFabricInput } from "@/lib/fabric/engine";
import { fabricDocument, fabricRates, IncompleteFabricRates, reviewedRatesMatch, validReviewedRates } from "@/lib/fabric/retail";
import { checkPermission } from "@/lib/rbac";
import { RETAIL_LIMITS } from "@/lib/retail-limit";
import { createSheet } from "@/lib/sheets";
import { runInOrg } from "@/lib/tenant";

export const runtime = "nodejs";
export const maxDuration = 60;

const unavailable = "Current Microsoft Fabric prices are unavailable. Try again shortly.";
const respond = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store" } });

async function lookup(request: Request, region: unknown, refresh: boolean, currency:unknown="USD") {
  if(!isFabricCurrency(currency)) return respond({error:"Choose a supported quote currency."},400);
  if (!isFabricRegion(region)) return respond({ error: "Choose a supported Fabric region." }, 400);
  const action = refresh ? "quote" : "lookup";
  const limit = RETAIL_LIMITS[action];
  if (!(await rateLimit(`fabric:${action}:${clientKey(request)}`, limit.limit, limit.windowSec))) {
    return respond({ error: limit.message }, 429);
  }
  try {
    const rates = refresh ? await withLivePrices(() => fabricRates(region, true, undefined, currency)) : await fabricRates(region, false, undefined, currency);
    return respond({ rates });
  } catch (error) {
    if (error instanceof IncompleteFabricRates) {
      return respond({ error: error.message, code: "incomplete_meters", region }, 422);
    }
    throw error;
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  if (params.getAll("region").length !== 1 || params.getAll("currency").length>1 || [...params.keys()].some(k=>k!=="region" && k!=="currency")) return respond({ error: "Choose one Fabric region." }, 400);
  try {
    return await lookup(request, params.get("region"), false,params.get("currency") ?? "USD");
  } catch {
    return respond({ error: unavailable }, 503);
  }
}

export async function POST(request: Request) {
  try { assertSameOrigin(request); } catch { return respond({ error: "Start this action in Meridian." }, 403); }
  try {
    const body = await readBoundedJson(request, 8192) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new BodyError("Check your Fabric settings.");
    if (body.refresh === true && Object.keys(body).every(key=>["region","refresh","currency"].includes(key))) return await lookup(request, body.region, true,body.currency);

    const user = await userFromRequest(request);
    if (!user) return respond({ error: "Sign in to save this quote." }, 401);
    const org = user.orgId;
    if (!org) return respond({ error: "Select an organization first." }, 403);
    const { input, expected } = body;
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (Object.keys(body).length !== 3 || !validFabricInput(input) || !validReviewedRates(expected) ||
        !name || name.length > 140 || /[\u0000-\u001f\u007f]/.test(name)) {
      throw new BodyError("Check your quote name, Fabric settings and reviewed prices.");
    }
    if (fabricAccess(input).unpricedSeats) throw new BodyError(missingProPrice);
    return await runInOrg(org, async () => {
      if (!(await checkPermission(user.id, "sheets:create", { resourceType: "workspace" }))) {
        return respond({ error: "You do not have permission to save a quote." }, 403);
      }
      const limit = RETAIL_LIMITS.quote;
      if (!(await rateLimit(`retail:quote:${user.id}`, limit.limit, limit.windowSec))) return respond({ error: limit.message }, 429);
      const rates = await withLivePrices(() => fabricRates(input.region, true,undefined,input.currency));
      if (!reviewedRatesMatch(input, expected, rates)) {
        return respond({ error: "Fabric prices changed. Review the updated quote before saving.", rates }, 409);
      }
      const document = fabricDocument(input, rates, name);
      const sheet = await createSheet(user, document).catch(() => null);
      if (!sheet) return respond({ error: "Could not confirm the save. Try again in a moment." }, 503);
      await recordActivity(org, user.id, {
        area: "sheets", action: "created a Fabric quote", resourceType: "sheet", resourceId: sheet.id,
      }, sheet.name).catch(() => console.error("Unable to record Fabric quote activity."));
      return respond({ sheetId: sheet.id }, 201);
    });
  } catch (error) {
    if (error instanceof IncompleteFabricRates) return respond({ error: error.message, code: "incomplete_meters" }, 503);
    if (error instanceof BodyError) return respond({ error: error.message }, error.status);
    return respond({ error: unavailable }, 503);
  }
}
