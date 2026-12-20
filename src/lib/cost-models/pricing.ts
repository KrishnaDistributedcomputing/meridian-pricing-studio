import "server-only";
import { createHash } from "node:crypto";
import { quoteDrafts } from "@/lib/azure/resolve";
import { billingBasisParts, billingBasisText } from "@/lib/pricing/basis";
import { costSheet } from "@/lib/pricing/engine";
import { blankDocument, MODEL_LABEL, type EstimateDocument } from "@/lib/pricing/types";
import { sanitizeDocument, tagTemplateQuote } from "@/lib/sheets";
import { modelDrafts } from "./catalog";
import type { CostModel, ModelQuote } from "./types";

export function validValues(model: CostModel, values: unknown): values is number[] {
  return Array.isArray(values) && values.length === model.inputs.length &&
    model.inputs.every(({ min, max, step }, i) => {
      const v = values[i];
      return Number.isSafeInteger(v) && v >= min && v <= max && (v - min) % step === 0;
    });
}

/** The preview and the saved quote use the same priced, tagged sheet.
 * Only server-defined meter selections can reach the public price service. */
export async function priceModel(model: CostModel, values: number[], name = model.title):
  Promise<{ quote: ModelQuote; document: EstimateDocument }> {
  if (!validValues(model, values)) throw new Error("Invalid workload quantities.");
  const { drafts, labels } = modelDrafts(model.id, values);
  const { lines } = await quoteDrafts(drafts, "USD", 2);
  if (!lines.length || lines.length !== drafts.length || lines.some(line =>
    !["live", "cache"].includes(line.priceSource) || !line.pricedAt || !Number.isFinite(Date.parse(line.pricedAt)) ||
    line.pricedCurrency !== "USD")) throw new Error("Current retail prices are required for every service.");

  // Keep stable architecture roles for attribution and the edited values for future repricing.
  const tagged = tagTemplateQuote({ info: { id: model.templateId }, drafts }, lines.map((line, i) => ({
    ...line, role: labels[i], draft: { ...line.draft, role: labels[i] },
  })));
  const document = sanitizeDocument(blankDocument({
    ...tagged, name, projectName: model.title, defaultRegion: model.region, currency: "USD",
    notes: [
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
    id: model.id, values, monthly: cost.monthly, annual: cost.annual, upfront: cost.upfront,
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
