import type { BomLine, SheetCost } from "@/lib/pricing/types";
import { pageCount, sortRows, type SortState, type Sorters } from "../data-table";

export type GroupBy = "none" | "service" | "tag";
type Row = { line: BomLine; index: number };
type Options = {
  query: string;
  groupBy: GroupBy;
  sort: SortState;
  page: number;
  pageSize: number;
};

/** Carry the sheet index through every view operation so edits and prices refer to the same line. */
export function bomView(items: BomLine[], cost: SheetCost, { query, groupBy, sort, page, pageSize }: Options) {
  const needle = query.trim().toLowerCase();
  const filtered = items
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => !needle || `${line.role} ${line.serviceName} ${line.spec} ${line.group} ${line.sku ?? ""}`.toLowerCase().includes(needle));
  const lineSorters: Sorters<Row> = {
    line: ({ line }) => line.role || line.serviceName,
    upfront: ({ index }) => cost.lines[index]?.upfront ?? 0,
    monthly: ({ index }) => cost.lines[index]?.monthly ?? 0,
    annual: ({ index }) => cost.lines[index]?.annual ?? 0,
  };
  const ordered = sortRows(filtered, lineSorters, sort);
  const linePages = pageCount(ordered.length, pageSize);
  const currentLinePage = Math.min(page, linePages);
  const visible = ordered.slice((currentLinePage - 1) * pageSize, currentLinePage * pageSize);
  return {
    groups: groupRows(visible, groupBy),
    total: ordered.length,
    linePages,
    currentLinePage,
    canReorder: !needle && !sort && groupBy === "none",
  };
}

export function groupKey(line: BomLine, groupBy: "service" | "tag"): string {
  return groupBy === "service" ? line.serviceFamily || "Other" : line.group || "Untagged";
}

function groupRows(rows: Row[], groupBy: GroupBy) {
  if (groupBy === "none") return [{ label: "", rows }];
  const map = new Map<string, Row[]>();
  for (const row of rows) {
    const key = groupKey(row.line, groupBy);
    map.set(key, [...(map.get(key) ?? []), row]);
  }
  return [...map.entries()].map(([label, grouped]) => ({ label, rows: grouped }));
}
