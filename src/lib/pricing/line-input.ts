import type { BomLine } from "./types";
import { logicalQuantity, quantityMultiplier } from "./workload";

export type NumberField = "hoursPerMonth" | "quantity";

// Aggregate meter hours may span multiple resources. One VM has at most 31 × 24 h.
// Zero deliberately removes the compute charge. Independently billed disks can remain.
export function fieldRules(line: BomLine, field: NumberField) {
  const quantity = field === "quantity";
  const max = quantity ? (line.kind === "bandwidth" ? Number.MAX_SAFE_INTEGER : 100_000 / quantityMultiplier(line)) : line.kind === "vm" ? 744 : 8760;
  const integer = quantity && ["vm", "redis", "cassandra", "disk", "aks"].includes(line.kind);
  const label = !quantity ? "Hours / month" : line.kind === "cassandra" ? "Cassandra nodes" :
    line.kind === "disk" ? "Managed disks" : line.kind === "aks" ? "AKS nodes" : line.kind === "bandwidth" ? "Outbound GB / month" :
    line.kind === "redis" ? "Redis instances" : "Quantity";
  const error = `${label} must be ${integer ? "a whole number " : ""}between 0 and ${max.toLocaleString("en-US")}.`;
  const valid = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) &&
    value >= 0 && value <= max && (!integer || Number.isInteger(value));
  return { label, max, integer, error, valid };
}

/** Reject malformed writes before the tolerant legacy reader can coerce blank inputs into zero. */
export function checkSheetNumbers(input: unknown) {
  const items = (input as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return;
  for (const [index, raw] of items.entries()) {
    const reject = (message: string) => {
      throw Object.assign(new Error(`Line ${index + 1}. ${message}`), { status: 400 });
    };
    if (!raw || typeof raw !== "object") reject("Check the line settings.");
    const line = { ...raw, draft: raw.draft ?? {}, components: raw.components ?? [] } as BomLine;
    const qty = fieldRules(line, "quantity");
    if (!Number.isFinite(line.quantity) || line.quantity < 0 || line.quantity > 100_000 ||
        !qty.valid(logicalQuantity(line))) reject(qty.error);
    const hours = fieldRules(line, "hoursPerMonth");
    if (!hours.valid(line.hoursPerMonth)) reject(hours.error);
  }
}
