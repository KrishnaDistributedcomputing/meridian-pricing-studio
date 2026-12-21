import type { SheetCost, UpfrontTerm } from "./types";

/** Group equal terms so long projections need at most three charges per month. */
export function upfrontTerms(cost: SheetCost): UpfrontTerm[] {
  const amounts = new Map<UpfrontTerm["months"], number>();
  for (const line of cost.lines) {
    for (const { months, amount } of line.upfrontTerms ?? []) {
      amounts.set(months, (amounts.get(months) ?? 0) + amount);
    }
  }
  return Array.from(amounts, ([months, amount]) => ({ months, amount }));
}

/** Month zero is the first purchase, already counted in the upfront total. */
export function renewalAt(terms: readonly UpfrontTerm[] | undefined, month: number): number {
  if (month <= 0 || !terms?.length) return 0;
  return terms.reduce((sum, term) => month % term.months === 0 ? sum + term.amount : sum, 0);
}
