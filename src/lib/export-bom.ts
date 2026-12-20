import { componentFor } from "./architecture/catalog";
import { costSheet } from "./pricing/engine";
import type { EstimateDocument } from "./pricing/types";
import { toCsv } from "./format";
import { MODEL_LABEL } from "./pricing/types";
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
      round(row.upfront),
      round(row.monthly),
      round(row.annual),
      MODEL_LABEL[line.model],
      line.spec,
      line.notes,
      ...(doc.architectureId ? [
        doc.architectureId, component ? component.component : "Outside design", line.owner || "", line.costCenter || "", line.environment || "",
        component ? component.pillar : "", component ? component.area : "", line.priceSource,
      ] : []),
    ];
  });
  const itemLast = body.length + 1;
  const rows: (string | number)[][] = [header, ...body, []];
  if (body.length) {
    const listMonthlyRow = rows.length + 1;
    rows.push(["List monthly", `=SUM(J2:J${itemLast})`]);
    const listUpfrontRow = rows.length + 1;
    rows.push(["List upfront", `=SUM(I2:I${itemLast})`]);
    const discountRow = rows.length + 1;
    rows.push(["Enterprise discount %", doc.eaDiscountPct]);
    const supportRow = rows.length + 1;
    rows.push(["Support / month", round(cost.supportMonthly)]);
    rows.push(["Net monthly", `=B${listMonthlyRow}*(1-B${discountRow}/100)+B${supportRow}`]);
    rows.push(["Net upfront", `=B${listUpfrontRow}*(1-B${discountRow}/100)`]);
  }
  rows.push([]);
  rows.push(["Currency", doc.currency]);
  rows.push(["Client", doc.clientName]);
  rows.push(["Project", doc.projectName]);
  rows.push(["Source", "Microsoft Azure Retail Prices API 2023-01-01-preview"]);
  return toCsv(rows);
}

function round(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export function sheetFileName(name: string, extension: string): string {
  const safe = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "pricing-sheet";
  return `${safe}.${extension}`;
}
