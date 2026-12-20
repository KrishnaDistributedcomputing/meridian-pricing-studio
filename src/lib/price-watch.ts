import { costLine } from "./pricing/engine";
import type { BomLine, EstimateDocument } from "./pricing/types";

export type PriceChange = { id: string; role: string; before: number; after: number; pct: number };

/** Lines whose monthly cost moved by at least `thresholdPct` between the saved and the freshly priced sheet. */
export function priceChanges(saved: EstimateDocument, fresh: BomLine[], thresholdPct = 1): PriceChange[] {
  const terms = { eaDiscountPct: saved.eaDiscountPct, devTest: saved.devTest, hybridBenefit: saved.hybridBenefit };
  const changes: PriceChange[] = [];
  saved.items.forEach((line, index) => {
    const next = fresh[index];
    if (!next) return;
    const before = costLine(line, terms).monthly;
    const after = costLine(next, terms).monthly;
    if (!(after > 0)) return; // A lookup that failed is not a price change.
    const pct = before > 0 ? ((after - before) / before) * 100 : 100;
    if (Math.abs(pct) >= thresholdPct && Math.abs(after - before) >= 0.01) changes.push({ id: line.id, role: line.role, before, after, pct });
  });
  return changes.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
}
