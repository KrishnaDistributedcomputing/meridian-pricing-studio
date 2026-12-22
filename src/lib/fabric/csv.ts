import { regionLabel } from "@/lib/azure/regions";
import { toCsv } from "@/lib/format";
import { calculateFabric, fabricQuoteScope, missingProPrice, PLANS, type FabricInput, type FabricRates } from "./engine";

const source = "https://azure.microsoft.com/en-us/pricing/details/microsoft-fabric/";
export const proSource = "https://www.microsoft.com/en-us/microsoft-fabric/features/power-bi/pricing";
// Match the quote's decimal rounding at half cents. Keep line precision for
// reconciliation, and compute the totals from the unrounded source amounts.
const decimal = (digits: number) => new Intl.NumberFormat("en-US", {
  minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false,
}).format;
const cents = decimal(2);
const detail = decimal(6);

export function fabricCsv(input: FabricInput, rates: FabricRates) {
  const q = calculateFabric(input, rates);
  if (q.unpricedSeats) throw new Error(missingProPrice);
  const pricedAt = new Date(rates.pricedAt).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  return toCsv([
    ["Microsoft Fabric", regionLabel(input.region), "F" + input.cu, PLANS[input.plan], q.currency, pricedAt],
    ["Component", "Calculation", "Quantity", `Rate (${q.currency})`, `Monthly (${q.currency})`, `Annual run rate (${q.currency})`, "Source"],
    ...q.lines.map(l => [l.label, l.formula, l.quantity, l.rate, detail(l.monthly), detail(l.monthly * 12),
      l.key === "extra" ? "Budget assumption" : l.key === "pro" ? "Seat assumption · " + proSource : "Azure retail · " + source]),
    ["Total", "", "", "", cents(q.monthly), cents(q.annual)],
    ["Reservation term commitment (already amortized)", cents(q.commitment)],
    [], ["Inputs", "Value"], ...Object.entries(input).map(([k, v]) => [k, String(v)]),
    ["Scope", fabricQuoteScope(input)],
    ["Exclusions", "Services beyond the external budget. Validate licensing and recovery with your tenant."],
  ]);
}
