import { costLine } from "./pricing/engine";
import type { BomLine, EstimateDocument } from "./pricing/types";

export type PriceChange = {
  id: string;
  index: number;
  role: string;
  before: number | null;
  after: number;
  pct: number | null;
  beforeUpfront: number | null;
  afterUpfront: number;
};

export type PricePreview = {
  revision: string;
  checkedAt: string;
  document: EstimateDocument;
  changes: PriceChange[];
  kept: Record<number, string>;
  warnings: string[];
};

/** Compare the whole quote, including upfront-only reservations and newly priced lines. */
export function priceChanges(saved: EstimateDocument, fresh: BomLine[]): PriceChange[] {
  const changes: PriceChange[] = [];
  saved.items.forEach((line, index) => {
    const next = fresh[index];
    if (!next) return;
    const before = costLine(line, saved);
    const after = costLine(next, saved);
    if (after.unpriced || (!before.unpriced && before.monthly === after.monthly && before.upfront === after.upfront)) return;
    changes.push({
      id: line.id, index, role: line.role,
      before: before.unpriced ? null : before.monthly, after: after.monthly,
      pct: before.monthly ? ((after.monthly - before.monthly) / before.monthly) * 100 : null,
      beforeUpfront: before.unpriced ? null : before.upfront, afterUpfront: after.upfront,
    });
  });
  return changes.sort((a, b) => Math.abs(b.pct ?? 0) - Math.abs(a.pct ?? 0));
}
