import "server-only";
import { createHash } from "node:crypto";
import { quoteDrafts } from "@/lib/azure/resolve";
import { billingBasisParts, billingBasisText } from "@/lib/pricing/basis";
import { costLine, costSheet } from "@/lib/pricing/engine";
import { blankDocument, MODEL_LABEL, type CurrencyCode, type EstimateDocument } from "@/lib/pricing/types";
import { sanitizeDocument, tagTemplateQuote } from "@/lib/sheets";
import { regionalPrices } from "./region-prices";
import { placementIssue } from "./region-guide";
import { placeDrafts } from "./regions";
import { regionLabel } from "@/lib/azure/regions";
import { costModels, modelDrafts } from "./catalog";
import type { CostModel, ModelQuote } from "./types";

import { validInputs as validValues, controlInputs } from "./controls";
import { addControls } from "./control-drafts";
export { validValues };
export class IncompleteRates extends Error {}

/** The preview and the saved quote use the same priced, tagged sheet.
 * Only server-defined meter selections can reach the public price service. */
export async function priceModel(model: CostModel, values: number[], name = model.title, currency: CurrencyCode = "USD"):
  Promise<{ quote: ModelQuote; document: EstimateDocument }> {
  if (!validValues(model, values)) throw new Error("Invalid workload quantities.");
  const issue = placementIssue(model);
  if (issue) throw new IncompleteRates(issue);
  const base = model.withControls ? values.slice(0, -controlInputs.length) : values;
  const { drafts, labels } = modelDrafts(model.id, base);
  placeDrafts(costModels.find(item => item.id === model.id)!, model, drafts);
  if (model.withControls) addControls(model.region, values.slice(base.length), drafts, labels);
  // The availability index contains USD rows. For other currencies request each
  // meter directly so no USD rate can enter a local-currency bill.
  const regional = currency === "USD" ? await regionalPrices(model,drafts).catch(()=>undefined) : undefined;
  const { lines, warnings, unitsPerUsd, fxSource } = await quoteDrafts(drafts, currency, 2, regional);
  const missing = drafts.flatMap((draft, i) => {
    const line = lines[i];
    return !line || !["live", "cache"].includes(line.priceSource) || !line.pricedAt || !Number.isFinite(Date.parse(line.pricedAt)) ||
      costLine(line, { eaDiscountPct:0, hybridBenefit:false, devTest:false }).unpriced ||
      line.pricedCurrency !== currency || line.region.toLowerCase() !== String(draft.region).toLowerCase()
      ? [labels[i] + " (" + regionLabel(String(draft.region).toLowerCase()) + ")"] : [];
  });
  if (missing.length) {
    const pending = missing.slice(0,3).join(", ") + (missing.length > 3 ? " and " + (missing.length - 3) + " more" : "");
    const transient = warnings?.some(w=>/timed out|timeout|rate limit|slow down|price request failed|stale Azure rate|service returned|live prices are unavailable/i.test(w));
    const reference = costModels.find(item=>item.id===model.id)!;
    const example = reference.region === model.region ? "" : " The example uses " + regionLabel(reference.region) + ".";
    throw new IncompleteRates(transient
      ? "Azure could not refresh retail prices for " + pending + ". Retry in a minute. Your selected region is unchanged."
      : "No complete set of retail prices for " + pending + ". Review the region guide for alternatives or retry." + example);
  }
  if (!lines.length || lines.length !== drafts.length) throw new Error("Incomplete retail prices.");

  // Keep stable architecture roles for attribution and the edited values for future repricing.
  const tagged = tagTemplateQuote({ info: { id: model.templateId }, drafts }, lines.map((line, i) => ({
    ...line, role: labels[i], draft: { ...line.draft, role: labels[i] },
  })));
  const document = sanitizeDocument(blankDocument({
    ...tagged, name, projectName: model.title, defaultRegion: model.region, currency, unitsPerUsd, fxSource,
    notes: [
      "Azure region · " + regionLabel(model.region),
      ...(model.secondaryRegion ? ["Second region · " + regionLabel(model.secondaryRegion)] : []),
      "Original workload inputs", ...model.inputs.map(({ label }, i) => label + " · " + values[i].toLocaleString("en-US")),
      ...model.assumptions,
    ].join("\n"),
  }));
  const cost = costSheet(document);
  if (cost.unpricedCount || document.items.length !== drafts.length ||
      ![cost.monthly, cost.annual, cost.upfront].every(value => Number.isFinite(value) && value >= 0)) {
    throw new Error("Incomplete price breakdown.");
  }
  const usageParts = document.items.map(line => billingBasisParts(line, document));
  const reviewed = {
    id: model.id, currency, values, monthly: cost.monthly, annual: cost.annual, upfront: cost.upfront,
    lines: document.items.map((line, i) => ({
      architectureRole: line.architectureRole!, role: line.role, service: line.serviceName, detail: line.spec, region: line.region,
      commitment: MODEL_LABEL[line.model], usage: billingBasisText(usageParts[i], document.currency), monthly: cost.lines[i].monthly,
    })),
  };
  // Stable across cache hits, new row IDs and a user renaming the quote. A rate,
  // usage or assumption change requires the buyer to review the new breakdown.
  const fingerprint = createHash("sha256").update(JSON.stringify([reviewed, document.notes])).digest("hex");
  const pricedAt = new Date(Math.min(...lines.map(item => Date.parse(item.pricedAt!)))).toISOString();
  const source = lines.some(line => line.priceSource === "cache") ? "cache" : "live";
  // Viewer formatting must never affect the review fingerprint.
  const displayLines = reviewed.lines.map((line, i) => ({ ...line, usageParts: usageParts[i] }));
  return { document, quote: { ...reviewed, lines: displayLines, fingerprint, pricedAt, source } };
}
