import { componentFor } from "./architecture/catalog";
import { clampEa, costSheet, isFabricAssumption } from "./pricing/engine";
import type { EstimateDocument } from "./pricing/types";
import { toCsv } from "./format";
import { HOURS_PER_MONTH, MODEL_LABEL } from "./pricing/types";
import { regionLabel } from "./azure/regions";

export function sheetToCsv(doc: EstimateDocument): string {
  const cost = costSheet(doc);
  const header = ["Role", "Service", "Family", "Group", "Region", "SKU", "Qty", "Hours", "Upfront", "Monthly", "Annual", "Model", "Spec", "Notes"];
  if (doc.architectureId) header.push("Architecture ID", "Component", "Owner", "Cost centre", "Environment", "Primary WAF pillar", "CAF focus", "Price source");
  const body = doc.items.map((line, index) => {
    const row = cost.lines[index];
    const component = doc.architectureId && componentFor(doc.architectureId, line.architectureRole);
    return [
      line.role,
      line.serviceName,
      line.serviceFamily,
      line.group,
      regionLabel(line.region),
      line.sku ?? "",
      line.quantity,
      line.hoursPerMonth,
      row.unpriced ? "" : round(row.upfront),
      row.unpriced ? "" : round(row.monthly),
      row.unpriced ? "" : round(row.annual),
      MODEL_LABEL[line.model],
      line.spec,
      [
        line.notes,
        row.unpriced && "Price unavailable. Excluded from totals.",
        !row.unpriced && line.model.startsWith("sp-") && `Savings plan billed for ${HOURS_PER_MONTH} hours per month. Hours column shows runtime.`,
        !row.unpriced && isFabricAssumption(line) && "Customer budget. No agreement discount.",
      ].filter(Boolean).join(" "),
      ...(doc.architectureId ? [
        doc.architectureId, component ? component.component : "Outside design", line.owner || "", line.costCenter || "", line.environment || "",
        component ? component.pillar : "", component ? component.area : "", row.unpriced ? "unpriced" : line.priceSource,
      ] : []),
    ];
  });
  const rows: (string | number)[][] = [header, ...body, []];
  if (body.length || cost.supportMonthly > 0 || cost.supportUnavailable) {
    // Detail amounts already include the discount. Export the engine's totals
    // directly so spreadsheets and plain CSV readers see the same figures.
    rows.push(["List monthly", round(cost.listMonthly)]);
    rows.push(["List upfront", round(cost.listUpfront)]);
    rows.push(["Enterprise discount %", clampEa(doc.eaDiscountPct)]);
    rows.push(["Support / month", cost.supportUnavailable ? "Exchange rate unavailable. Excluded from totals." : round(cost.supportMonthly)]);
    rows.push(["Net monthly", round(cost.monthly)]);
    rows.push(["Net upfront", round(cost.upfront)]);
    if (cost.unpricedCount) rows.push(["Unpriced lines excluded from totals", cost.unpricedCount]);
  }
  rows.push([]);
  rows.push(["Currency", doc.currency]);
  rows.push(["Client", doc.clientName]);
  rows.push(["Project", doc.projectName]);
  rows.push(["Source", "Microsoft Azure Retail Prices API 2023-01-01-preview"]);
  rows.push(["Annual recurring excluding upfront", round(cost.annual)]);
  rows.push(["3-year total including renewals", round(cost.tco3y)]);
  if (doc.eaDiscountPct > 0) rows.push(["Discount basis", "Usage and commitments before support and fixed customer budgets."]);
  return toCsv(rows);
}

function round(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function sheetFileName(name: string, extension: string): string {
  const safe = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "pricing-sheet";
  return `${safe}.${extension}`;
}
