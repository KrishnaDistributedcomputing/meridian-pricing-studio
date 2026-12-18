import { costSheet } from "../pricing/engine";
import { ENVIRONMENT_LABEL, type EstimateDocument, type SheetCost } from "../pricing/types";
import { effectiveMonthly, environmentOf } from "./plan";

export type ShowbackDimension = "costCenter" | "environment" | "owner" | "group";

export const DIMENSION_LABEL: Record<ShowbackDimension, string> = {
  costCenter: "Cost centre",
  environment: "Environment",
  owner: "Owner",
  group: "Workload",
};

export type ShowbackRow = {
  key: string;
  direct: number;
  shared: number;
  total: number;
  share: number;
  lines: number;
};

export type Showback = {
  rows: ShowbackRow[];
  /** Platform lines and support, before they are spread. */
  sharedPool: number;
  total: number;
  /** Share of spend that has a real value for this dimension (not "Unallocated"). */
  allocatedRatio: number | null;
};

export const UNALLOCATED = "Unallocated";
const SHARED = "Shared platform";

/**
 * Splits monthly cost (reservations amortized) by cost centre, environment, owner or workload.
 * With `spreadShared`, shared platform lines and support are spread over the other rows in
 * proportion to their direct cost, the usual showback convention.
 */
export function showback(doc: EstimateDocument, dimension: ShowbackDimension, spreadShared: boolean, cost?: SheetCost): Showback {
  const sheet = cost ?? costSheet(doc);
  const direct = new Map<string, { amount: number; lines: number }>();
  let sharedPool = sheet.supportMonthly;
  doc.items.forEach((line, index) => {
    const amount = effectiveMonthly(sheet.lines[index]);
    const env = environmentOf(line).environment;
    if (spreadShared && env === "shared") {
      sharedPool += amount;
      return;
    }
    const key = keyFor(dimension, line, env);
    const row = direct.get(key) ?? { amount: 0, lines: 0 };
    row.amount += amount;
    row.lines += 1;
    direct.set(key, row);
  });

  if (!spreadShared && sharedPool > 0) {
    const row = direct.get("Support") ?? { amount: 0, lines: 0 };
    row.amount += sharedPool;
    direct.set("Support", row);
    sharedPool = 0;
  }

  const directTotal = [...direct.values()].reduce((sum, row) => sum + row.amount, 0);
  const rows: ShowbackRow[] = [...direct.entries()].map(([key, row]) => {
    const shared = spreadShared && directTotal > 0 ? (sharedPool * row.amount) / directTotal : 0;
    return { key, direct: row.amount, shared, total: row.amount + shared, share: 0, lines: row.lines };
  });
  if (spreadShared && directTotal === 0 && sharedPool > 0) rows.push({ key: SHARED, direct: 0, shared: sharedPool, total: sharedPool, share: 0, lines: 0 });
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  for (const row of rows) row.share = total > 0 ? row.total / total : 0;
  rows.sort((a, b) => (a.key === UNALLOCATED ? 1 : b.key === UNALLOCATED ? -1 : b.total - a.total));
  const unallocated = rows.find((row) => row.key === UNALLOCATED)?.direct ?? 0;
  return { rows, sharedPool, total, allocatedRatio: directTotal > 0 ? 1 - unallocated / directTotal : null };
}

function keyFor(dimension: ShowbackDimension, line: EstimateDocument["items"][number], env: ReturnType<typeof environmentOf>["environment"]): string {
  if (dimension === "environment") return env ? ENVIRONMENT_LABEL[env] : UNALLOCATED;
  if (dimension === "costCenter") return line.costCenter?.trim() || UNALLOCATED;
  if (dimension === "owner") return line.owner?.trim() || UNALLOCATED;
  return line.group?.trim() || UNALLOCATED;
}

export function showbackCsv(doc: EstimateDocument, data: Showback, dimension: ShowbackDimension): string {
  const head = [DIMENSION_LABEL[dimension], "Lines", "Direct monthly", "Shared allocation", "Total monthly", "Annual", "Share"];
  const body = data.rows.map((row) => [row.key, String(row.lines), fixed(row.direct), fixed(row.shared), fixed(row.total), fixed(row.total * 12), `${(row.share * 100).toFixed(1)}%`]);
  const lines = [[`${doc.name} showback (${doc.currency}, monthly with reservations amortized)`], head, ...body];
  return lines.map((cells) => cells.map(csvCell).join(",")).join("\r\n");
}

function fixed(value: number): string {
  return value.toFixed(2);
}

function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) && !/^-?\d/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
