import { unitsPerUsd } from "@/lib/azure/resolve";
import { REGIONS } from "@/lib/azure/regions";
import { CURRENCIES } from "@/lib/pricing/types";
import { stableTotal } from "@/lib/money-precision";
import { InputError } from "./contract";

// The MCP boundary validates each tool's schema before dispatch.
export type Args = Record<string, any>;
export type Source = { source: "azure_retail" | "engine_rule" | "user_input"; sourceId: string; version: string; asOf: string };
export type Line = {
  lineId: string; componentId: string | null; service: string; sku: string; meter: string; region: string;
  quantity: string; unit: string; unitPrice: string | null; status: "priced" | "manual" | "included" | "unavailable";
  monthly: string | null; upfront: string | null; formula: string; source: Source;
  billedQuantity?: string; rateUnitSize?: string; purchaseOption?: string;
};
export type Breakdown = { lines: Line[]; assumptions: string[]; exclusions: string[]; warnings: string[] };
export function market(region: string, currency: any) {
  if (!REGIONS.some(item => item.id === region) || !CURRENCIES.includes(currency)) {
    throw new InputError("Choose a listed Azure region and currency.");
  }
}
export function source(sourceId: string, asOf: string, version: string, source: Source["source"] = "azure_retail"): Source {
  return { sourceId: sourceId.slice(0, 256), asOf, version, source };
}

const fixed = new Intl.NumberFormat("en-US", { useGrouping: false, maximumFractionDigits: 18 });
export function decimal(value: number) {
  if (!Number.isFinite(value) || value < 0 || value >= 1e24) throw new InputError("Cost or quantity outside the supported range.");
  const s = fixed.format(stableTotal(value));
  if (value && s === "0") throw new InputError("Cost is below the supported precision.");
  return s;
}
export function rate(value: number | undefined) {
  return value ? decimal(value) : null;
}
export function engineLine(index: number, service: string, sku: string, meter: string, region: string, unit: string, quantity: number, unitPrice: number | undefined, total: number | null, formula: string, evidence: Source): Line {
  return {
    lineId: "line-" + (index+1), componentId: "item-" + index, service, sku: sku.slice(0,160), meter: meter.slice(0,160), region,
    unit, quantity: decimal(quantity), unitPrice: rate(unitPrice), monthly: total === null ? null : decimal(total),
    upfront: total === null ? null : "0", status: total === null ? "unavailable" : total ? "priced" : "included",
    formula: formula.slice(0,1200), source: evidence, purchaseOption: "payg",
  };
}

// Architecture and AVD native rate cards use USD and CAD respectively.
// Report the same retail ratio as the portal. Never relabel an unresolved rate.
export async function conversion(from: string, to: string, notes: string[]) {
  if (from === to) return 1;
  const [a,b] = await Promise.all([unitsPerUsd(from), unitsPerUsd(to)]);
  if ([a,b].some(x => x.source === "unavailable" || !(x.unitsPerUsd > 0))) throw new InputError("Unable to verify the requested comparison currency.");
  const factor = b.unitsPerUsd / a.unitsPerUsd;
  notes.push("Planning conversion from " + from + " to " + to + " × " + decimal(factor) +
    " using the portal retail ratio, retrieved " + [a.fetchedAt,b.fetchedAt].filter(Boolean).sort()[0] + ". Confirm in Azure Pricing Calculator.");
  return factor;
}
