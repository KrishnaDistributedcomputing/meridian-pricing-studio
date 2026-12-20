import { toCsv } from "../format";
import type { EstimateDocument, SheetCost } from "../pricing/types";
import { AREAS, PILLARS, type Design } from "./types";

export type SourceRow = { id: string; name: string; detail: string; monthly: number | null };
export type Workbook = { name: string; currency: string; lines: SourceRow[] };
export type Assignment = { designId: string; node: number };
export type Tags = { owner: string; environment: string; costCenter: string };
export type Row = SourceRow & {
  node: number; region?: string; service?: string; group?: string; tags?: Tags; source?: string; originalRole?: string;
};
export type Budget = Record<string, string>;

export function budgetAmount(value: string | undefined, fallback: number): number | null {
  if (value === undefined) return fallback;
  if (!/^\d{1,12}(\.\d{0,2})?$/.test(value)) return null;
  return Number(value);
}

export function sheetRows(doc: EstimateDocument, cost: SheetCost, design: Design): Row[] {
  return doc.items.map((line, i) => {
    const amount = cost.lines[i];
    return {
      id: line.id, name: line.role || line.serviceName, detail: line.spec, originalRole: line.architectureRole,
      service: line.serviceName, group: line.group, region: line.region, source: line.priceSource,
      node: design.nodes.findIndex(node => node[3].some(role => role === line.architectureRole)),
      monthly: !amount || amount.unpriced || line.priceSource === "unpriced" ? null : amount.monthly,
      tags: { owner: line.owner || "", environment: line.environment || "", costCenter: line.costCenter || "" },
    };
  });
}

// One input row is assigned to at most one architecture and component. Unassigned rows
// never turn into a zero-dollar estimate and sample amounts never fill workbook gaps.
export function workbookRows(book: Workbook, assignments: Record<string, Assignment>, id: string): Row[] {
  return book.lines.map(line => {
    const target = assignments[line.id];
    return { ...line, node: target?.designId === id ? target.node : -1 };
  });
}

export const sum = (rows: SourceRow[]) => rows.reduce((total, row) => total + (row.monthly ?? 0), 0);

export function componentCosts(design: Design, rows: Row[]) {
  return design.nodes.map(([label, icon, parent], i) => {
    const lines = rows.filter(row => row.node === i);
    const monthly = lines.length && lines.every(row => row.monthly !== null) ? sum(lines) : null;
    return { label, icon, parent, monthly };
  });
}

export function breakdown(rows: Row[], design: Design, by: "pillar" | "area") {
  const totals = new Map<string, Row[]>();
  for (const row of rows) {
    const node = design.nodes[row.node];
    if (!node) continue;
    const key = by === "pillar" ? PILLARS[node[5]] : AREAS[node[6]];
    if (!totals.has(key)) totals.set(key, []);
    totals.get(key)!.push(row);
  }
  return [...totals].map(([label, items]) => ({ label, monthly: sum(items), count: items.length }))
    .sort((a, b) => b.monthly - a.monthly);
}

export function costCsv(rows: Row[], id: string, design: Design, currency: string, source: string, defaults?: Tags) {
  return toCsv([
    ["Architecture ID", "Design", "Component", "Role", "Original role", "Service", "Group", "Region", "Basis", "Owner",
      "Environment", "Cost centre", "Primary WAF pillar", "CAF focus", "Source", "Rate source", "Currency", "Monthly", "Annual run rate", "Line ID", "Microsoft Learn"],
    ...rows.map(row => {
      const node = design.nodes[row.node];
      const tags = row.tags ?? defaults;
      return [id, design.title, node?.[0] || "Outside design", row.name, row.originalRole || "", row.service || "", row.group || "",
        row.region || "", row.detail, tags?.owner || "", tags?.environment || "", tags?.costCenter || "",
        node ? PILLARS[node[5]] : "", node ? AREAS[node[6]] : "", source, row.source || "", currency, row.monthly ?? "",
        row.monthly === null ? "" : Number((row.monthly * 12).toFixed(6)), row.id, design.source];
    }),
  ]);
}
