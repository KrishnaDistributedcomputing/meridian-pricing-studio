import { asCurrency } from "@/lib/cost-models/currency";
import { placementIssue } from "@/lib/cost-models/region-guide";
import { locate } from "@/lib/cost-models/regions";
import { withControls } from "@/lib/cost-models/controls";
import { BodyError, readBoundedJson } from "@/lib/bounded-body";
import { costModels } from "@/lib/cost-models/catalog";
import { validValues } from "@/lib/cost-models/pricing";

export const unavailable = "Current Azure prices are unavailable for this model. Try again shortly.";

export function respond(body: unknown, status: number, lifetime = 0) {
  const cache = lifetime > 0 ? `public, max-age=0, s-maxage=${lifetime}, must-revalidate` : "private, no-store";
  return Response.json(body, { status, headers: { "cache-control": cache } });
}

export function failure(error: unknown, message = unavailable) {
  if (error instanceof BodyError) return respond({ error: error.message }, error.status);
  return respond({ error: message }, 503);
}

// Only an allowlisted scenario and its bounded controls reach the pricing engine.
// Never accept a document, rates, an Azure filter or customer terms from a browser.
export async function readInput(request: Request, fields: string[]) {
  const input = await readBoundedJson(request, 8192) as Record<string, unknown> | null;
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => key !== "currency" && key !== "id" && key !== "values" && key !== "controls" && key !== "region" && key !== "secondaryRegion" && !fields.includes(key))) {
    throw new BodyError("Check the cost model settings.");
  }
  if (input.controls !== undefined && input.controls !== true) throw new BodyError("Invalid control selection.");
  const currency = input.currency === undefined ? "USD" : asCurrency(input.currency);
  if (!currency) throw new BodyError("Choose a supported estimate currency.");
  const base = costModels.find(item => item.id === input.id);
  const regional = base && locate(base, input.region, input.secondaryRegion);
  if (base && !regional) throw new BodyError("Choose valid, distinct Azure regions for this design.");
  const model = regional && input.controls ? withControls(regional) : regional;
  if (!model || !validValues(model, input.values)) throw new BodyError("Choose a cost model and valid quantities.");
  const issue = placementIssue(model);
  if (issue) throw new BodyError(issue, 422);
  return { model, values: input.values, input, currency };
}
