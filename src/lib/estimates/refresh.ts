import "server-only";
import { withLivePrices } from "../azure/client";
import { isAiQuote, matchAiQuote } from "../ai/saved-quote";
import { decimalAdd, decimalSubtract } from "./money";
import { matchRetailLines } from "./retail-match";
import { addVersion, fromVersion, openEstimate } from "./store";
import { sha256, type EstimateDb, type Failure } from "./store-core";
import { XLSX_MIME, type ParsedEstimate, type ParsedLine } from "./parser";
import { refreshWorkbook } from "./refresh-workbook";

export type Movement = { before: string | null; after: string | null; delta: string };
export type RefreshReview = {
  version: number;
  currency: string;
  checkedAt: string;
  fingerprint: string;
  monthly: Movement;
  annual: Movement;
  upfront: Movement;
  unallocated: { monthly: string; upfront: string; annual: string };
  matched: number;
  changed: number;
  blocked: string;
  rows: {
    order: number;
    matched: boolean;
    reason: string;
    monthly: Movement;
    upfront: Movement;
  }[];
};

function movement(before: string | null, after: string | null): Movement {
  const delta = decimalSubtract(after ?? "0", before ?? "0");
  return { before, after: Number(delta) === 0 ? before : after, delta };
}
const annualize = (monthly: string) => decimalAdd(Array<string>(12).fill(monthly));
const sum = (lines: ParsedLine[], key: "monthlyCost" | "upfrontCost") => decimalAdd(lines.map((item) => item[key] ?? "0"));

/** Apply only reviewed differences. A stored total can include support, credits,
 * or other charges outside the item rows. Do not drop those on a refresh. */
export function compareRetail(
  estimate: ParsedEstimate, matches: Awaited<ReturnType<typeof matchRetailLines>>, negotiated: boolean,
) {
  const rows = estimate.lines.map((line, index) => {
    const rate = matches[index];
    const matched = rate?.matched === true;
    return {
      order: line.lineOrder, matched, reason: rate?.reason || "No matching rate.",
      monthly: movement(line.monthlyCost, matched ? rate.monthlyCost : line.monthlyCost),
      upfront: movement(line.upfrontCost, matched ? rate.upfrontCost : line.upfrontCost),
    };
  });
  const matched = rows.filter((row) => row.matched).length;
  const changed = rows.filter((row) => Number(row.monthly.delta) !== 0 || Number(row.upfront.delta) !== 0).length;
  const before = estimate.monthlyTotal!;
  const annual = estimate.annualTotal ?? annualize(before);
  const upfront = estimate.upfrontTotal ?? sum(estimate.lines, "upfrontCost");
  const monthlyDelta = decimalAdd(rows.map((row) => row.monthly.delta));
  const upfrontDelta = decimalAdd(rows.map((row) => row.upfront.delta));
  const totals = {
    monthly: movement(before, decimalAdd([before, monthlyDelta])),
    annual: movement(annual, decimalAdd([annual, annualize(monthlyDelta)])),
    upfront: movement(upfront, decimalAdd([upfront, upfrontDelta])),
  };
  const unallocated = {
    monthly: decimalSubtract(before, sum(estimate.lines, "monthlyCost")),
    annual: decimalSubtract(annual, annualize(before)),
    upfront: decimalSubtract(upfront, sum(estimate.lines, "upfrontCost")),
  };
  const verified = matches.find(rate => rate.matched);
  const discount = verified && "discountPct" in verified ? verified.discountPct : undefined;
  const blocked = negotiated && typeof discount === "number" && discount > 0
    ? `This preview applies your saved ${discount}% MACC discount to updated Azure retail rates. Review your agreement and save a new quote in AI costs to change negotiated pricing.`
    : negotiated ? "This is a retail comparison only. Negotiated rates must be updated from your agreement."
    : !matched ? "No lines could be verified. Check the reasons below or upload a more detailed export."
    : !changed ? "All verified prices are unchanged. No new version is needed."
    : Object.values(totals).some((item) => Number(item.after) < 0 || !Number.isFinite(Number(item.after)))
      ? "These totals do not reconcile. Check the source export before saving." : "";
  return { rows, ...totals, unallocated, matched, changed, blocked };
}

type Confirmation = Pick<RefreshReview, "fingerprint" | "checkedAt">;
const conflict = (error: string): Failure => ({ ok: false, code: "conflict", error });

/** A preview never writes to the estimate. On confirmation the server obtains
 * rates again and verifies the entire comparison, never accepting client totals.
 * This works across app instances without storing a private preview. */
export async function refreshEstimate(
  db: EstimateDb, userId: string, id: string, expectedVersion: number, confirmation?: Confirmation,
) {
  const current = await openEstimate(db, userId, id);
  if (!current.ok) return current;
  if (current.status !== "active" || current.pricingHidden || current.role === "viewer") {
    return { ok: false as const, code: "denied", error: "Refresh requires edit access to an active estimate with visible prices." };
  }
  if (current.currentVersion !== expectedVersion || current.version.versionNumber !== expectedVersion) {
    return conflict("The estimate has changed. Reload the latest version and review prices again.");
  }
  if (current.workbookSnapshot) {
    return { ok: false as const, code: "workbook_snapshot", error: "Excel exports keep their original prices. Export an updated workbook from Azure Pricing Calculator and upload it under Versions." };
  }
  if (current.version.summaryOnly || !current.lines.length || current.version.monthlyTotal == null) {
    return { ok: false as const, code: "invalid", error: "Upload a version with service details to check Azure prices." };
  }
  if (confirmation) {
    const age = Date.now() - Date.parse(confirmation.checkedAt);
    if (!Number.isFinite(age) || age < -30_000 || age > 15 * 60_000) return conflict("This review expired. Refresh prices again.");
  }
  const estimate = fromVersion(current);
  const currency = current.version.currency;
  const rates = await withLivePrices(() => isAiQuote(estimate.lines)
    ? matchAiQuote(estimate.lines, currency) : matchRetailLines(estimate.lines, currency, estimate.priceLevel));
  const comparison = compareRetail(estimate, rates, current.negotiated);
  const checkedAt = confirmation?.checkedAt ?? new Date().toISOString();
  const fingerprint = sha256(Buffer.from(JSON.stringify([userId, id, current.version.id, expectedVersion, currency, checkedAt, comparison])));
  const review: RefreshReview = { ...comparison, currency, version: expectedVersion, checkedAt, fingerprint };
  if (!confirmation) return { ok: true as const, review };
  if (fingerprint !== confirmation.fingerprint) return conflict("Prices or availability changed since this preview. Review the latest comparison before saving.");
  if (review.blocked) return { ok: false as const, code: "invalid", error: review.blocked };

  const changeNote = `Azure retail refresh from v${expectedVersion}. ${review.changed} changed, ${review.matched} verified, ${review.rows.length - review.matched} retained without a new rate.`;
  const first = rates[0];
  const ai = first?.matched && "batchBasis" in first && typeof first.batchBasis === "string"
    && "deployment" in first && typeof first.deployment === "string"
    ? { Deployment: first.deployment, "Batch assumption": first.batchBasis } : null;
  const updated: ParsedEstimate = {
    ...estimate, createdUtc: checkedAt, monthlyTotal: review.monthly.after,
    annualTotal: review.annual.after, upfrontTotal: review.upfront.after,
    scenario: ai ? estimate.scenario.replace(/Global (Standard( \+ Global Batch)?|Batch)$/, ai.Deployment) : estimate.scenario,
    assumptions: { ...estimate.assumptions, ...ai, refresh: changeNote },
    lines: estimate.lines.map((line, i) => {
      const row = review.rows[i];
      const quote = rates[i];
      const source = quote.matched && "rates" in quote ? quote.rates as ParsedLine["rates"] : line.rates;
      return {
        ...line, monthlyCost: row.monthly.after, upfrontCost: row.upfront.after,
        licensing: quote.matched && "licensing" in quote && typeof quote.licensing === "string" ? quote.licensing : line.licensing,
        rates: { ...source, retailReview: { checkedAt, matched: row.matched, reason: row.reason } },
      };
    }),
  };
  return addVersion(db, userId, id, {
    expectedVersion, estimate: updated, changeNote, retailRefresh: true,
    bytes: await refreshWorkbook(updated, review),
    fileName: `Meridian-Azure-pricing-v${expectedVersion + 1}.xlsx`, mimeType: XLSX_MIME,
  });
}
