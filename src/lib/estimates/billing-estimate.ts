import { toCsv } from "../format";
import { CURRENCIES } from "../pricing/types";
import { decimalSubtract } from "./money";
import type { ParsedEstimate } from "./parser-core";

export type BillingEstimate = ParsedEstimate & {
  currency: string; monthlyTotal: string; upfrontTotal: string; currencyConfirmed: boolean;
};

export function billingCurrencies(quote: ParsedEstimate) {
  return quote.currencyFlag === "Ambiguous dollar sign."
    ? CURRENCIES.filter(code => ["USD","CAD","AUD","NZD","SGD"].includes(code))
    : [...CURRENCIES];
}

// Only Calculator exports read by parseBillingWorkbook reach this view.
export function billingEstimate(quote: ParsedEstimate, selected: string): BillingEstimate {
  const currency = quote.currency || selected;
  if (!currency || !billingCurrencies(quote).some(code => code === currency))
    throw Error("Confirm a supported currency from Azure Pricing Calculator.");
  if (quote.monthlyTotal == null || quote.upfrontTotal == null) throw Error("Check both workbook totals.");
  return { ...quote, currency, currencyConfirmed: !quote.currency,
    monthlyTotal: quote.monthlyTotal, upfrontTotal: quote.upfrontTotal };
}

export function billingChange(current: BillingEstimate, next: BillingEstimate) {
  if (current.currency !== next.currency) return null;
  return {
    monthly: decimalSubtract(next.monthlyTotal, current.monthlyTotal),
    upfront: decimalSubtract(next.upfrontTotal, current.upfrontTotal),
  };
}

export function billingCsv(estimate: BillingEstimate) {
  const safe = (s: string) => s.replace(/^[\s\uFEFF]+/, "");
  return toCsv([
    ["Source", "Azure Pricing Calculator export"],
    ["Type", "Planning estimate"],
    ["Currency", estimate.currency, estimate.currencyConfirmed ? "Confirmed by user" : "Workbook"],
    ["Pricing date", safe(estimate.createdUtc || "Unspecified")],
    ["Agreement", safe(estimate.agreement || "Unspecified")],
    ["Service", "Region", "Description", "Monthly " + estimate.currency, "Upfront " + estimate.currency],
    ...estimate.lines.map(l => [safe(l.service), safe(l.region), safe(l.label), l.monthlyCost!, l.upfrontCost!]),
    ["Total", "", "", estimate.monthlyTotal, estimate.upfrontTotal],
  ]);
}
