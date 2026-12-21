import type { ModelQuote } from "../cost-models/types";
import { toCsv } from "../format";
import { currentRole } from "./roles";
import type { designBudget } from "./catalog";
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

// Retain the workbook’s own labels and quantities. In particular, an older
// budget has no host storage row and must never inherit the new sample cost.
export function budgetRows(design: ReturnType<typeof designBudget>, edits: Budget, supplied?: Budget, reference?: ModelQuote): Row[] {
  const retail = new Map(!supplied ? referenceQuote(design, reference)?.lines.map(line => [line.architectureRole, line]) : []);
  const roles = new Map(Object.keys(supplied ?? {}).map(role => [currentRole(design.id, role), role]));
  return design.lines.flatMap(line => {
    const original = roles.get(line.role);
    if (supplied && !original) return [];
    const id = original ?? line.role;
    const live = retail.get(line.role);
    return [{
      ...line, id, name: id, originalRole: original, detail: live?.detail ?? (id === line.role ? line.basis : "Original workbook quantities"),
      monthly: budgetAmount(edits[id], Number(supplied?.[id] ?? live?.monthly ?? line.monthly)),
    }];
  });
}

export function sheetRows(doc: EstimateDocument, cost: SheetCost, design: Design): Row[] {
  return doc.items.map((line, i) => {
    const amount = cost.lines[i];
    const role = currentRole(doc.architectureId, line.architectureRole ?? "");
    return {
      id: line.id, name: line.role || line.serviceName, detail: line.spec, originalRole: line.architectureRole,
      service: line.serviceName, group: line.group, region: line.region, source: line.priceSource,
      node: design.nodes.findIndex(node => node[3].includes(role)),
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
  return design.nodes.map(([label, icon, parent, , , , , reverse], i) => {
    const lines = rows.filter(row => row.node === i);
    const monthly = lines.length && lines.every(row => row.monthly !== null) ? sum(lines) : null;
    return { label, icon, parent, monthly, ...(reverse && { reverse }) };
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

// A partial batch response must never produce a hybrid of snapshot and current
// charges. Qualify the entire starting quote before using any of its meters.
export function referenceQuote(design: ReturnType<typeof designBudget>, quote?: ModelQuote) {
  if (quote?.id !== design.id || !Array.isArray(quote.lines) || quote.lines.length !== design.lines.length ||
      !["cache", "live"].includes(quote.source) || !Number.isFinite(quote.upfront) || quote.upfront < 0 ||
      !Number.isFinite(quote.annual) || Math.abs(quote.annual - quote.monthly * 12) > .0001 ||
      !Number.isFinite(Date.parse(quote.pricedAt)) || !Number.isFinite(quote.monthly)) return;
  const normalize = (region: string) => region.replace(/\s/g, "").toLowerCase();
  const sites = new Map(design.lines.map(line => [line.role, normalize(line.region)]));
  for (const line of quote.lines) {
    if (!line || typeof line.region !== "string" || !Number.isFinite(line.monthly) || line.monthly < 0 ||
        sites.get(line.architectureRole) !== normalize(line.region) || !sites.delete(line.architectureRole)) return;
  }
  const total = quote.lines.reduce((sum, line) => sum + line.monthly, 0);
  if (Math.abs(total - quote.monthly) > .000001) return;
  return quote;
}
