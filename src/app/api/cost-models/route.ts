import { assertSameOrigin, clientKey, rateLimit } from "@/lib/auth";
import { withLivePrices } from "@/lib/azure/client";
import { asCurrency } from "@/lib/cost-models/currency";
import type { CurrencyCode } from "@/lib/pricing/types";
import { costModels } from "@/lib/cost-models/catalog";
import { IncompleteRates, priceModel } from "@/lib/cost-models/pricing";
import { BATCH_SIZE, type ModelResult } from "@/lib/cost-models/types";
import { RETAIL_LIMITS } from "@/lib/retail-limit";
import { failure, readInput, respond, unavailable } from "./shared";

export const runtime = "nodejs";
// Leave 15 seconds after the retail deadline for validation and persistence.
export const maxDuration = 90;

// Only public defaults can be shared across visitors. Coalesce concurrent page
// loads without storing personalized inputs, documents or failed prices.
const pending = new Map<string, Promise<ModelResult>>();
function oneDefault(model: typeof costModels[number], currency: CurrencyCode) {
  const key = currency + ":" + model.id;
  const existing = pending.get(key);
  if (existing) return existing;
  const work = (async ():Promise<ModelResult> => {
    try {
      const { quote } = await priceModel(model, model.inputs.map(input => input.initial), undefined, currency);
      return { id: model.id, quote };
    } catch (error) {
      return { id: model.id, error: error instanceof IncompleteRates ? error.message : unavailable };
    }
  })().finally(() => pending.delete(key));
  pending.set(key, work);
  return work;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const currency = asCurrency(params.get("currency") ?? "USD");
  const batch = params.get("batch") ?? "0";
  const start = Number(batch) * BATCH_SIZE;
  const id=params.get("id");
  const group=costModels.slice(start,start+BATCH_SIZE);
  const selected=id===null ? group : group.filter(model=>model.id===id);
  if (!currency || params.getAll("currency").length > 1 || !/^(0|[1-9]\d*)$/.test(batch) || start >= costModels.length ||
      [...params.keys()].some(key => key !== "currency" && key !== "batch" && key !== "id") || params.getAll("batch").length > 1 ||
      !selected.length || params.getAll("id").length>1 || (id!==null && !params.has("batch"))) {
    return respond({ error: "Choose a valid group of cost models." }, 400);
  }
  try {
    if (!(await rateLimit(`models:defaults:${clientKey(request)}`, 60, 60))) {
      return respond({ error: RETAIL_LIMITS.lookup.message }, 429);
    }
    // Detail pages need one design. Landing cards retain the batched response.
    const results = await Promise.all(selected.map(model => oneDefault(model, currency)));
    // Do not extend the six-hour retail cache or cache partial outages.
    const oldest = Math.min(...results.map(result => result.quote ? Date.parse(result.quote.pricedAt) : 0));
    const lifetime = Math.min(300, Math.floor((oldest + 6 * 60 * 60 * 1000 - Date.now()) / 1000));
    return respond({ results }, 200, lifetime);
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try { assertSameOrigin(request); } catch { return respond({ error: "Start this action in Meridian." }, 403); }
  try {
    const { model, values, input, currency } = await readInput(request, ["refresh"]);
    if (input.refresh !== undefined && typeof input.refresh !== "boolean") return respond({ error: "Invalid refresh option." }, 400);
    const action = input.refresh ? "quote" : "lookup";
    const limit = RETAIL_LIMITS[action];
    if (!(await rateLimit(`models:${action}:${clientKey(request)}`, limit.limit, limit.windowSec))) {
      return respond({ id: model.id, error: limit.message }, 429);
    }
    const price = () => priceModel(model, values, undefined, currency);
    const result = await (input.refresh ? withLivePrices(price, 75_000) : price()).catch(error => {
      if (error instanceof IncompleteRates) return error;
      return null;
    });
    if (result instanceof IncompleteRates) return respond({ id: model.id, error: result.message }, 503);
    return result
      ? respond({ id: model.id, quote: result.quote }, 200)
      : respond({ id: model.id, error: unavailable }, 503);
  } catch (error) {
    return failure(error);
  }
}
