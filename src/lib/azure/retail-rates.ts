import type { RetailItem, SavingsPlanRate } from "./client";

/** A missing starting tier or conflicting prices at one threshold cannot form a usable quote. */
export function retailTiers(items: RetailItem[]) {
  const rates = new Map<number, number>();
  for (const { tierMinimumUnits: minimum, retailPrice: price, unitOfMeasure } of items) {
    if (unitOfMeasure !== items[0].unitOfMeasure || !Number.isFinite(minimum) || minimum < 0 ||
      !Number.isFinite(price) || price < 0 || (rates.has(minimum) && rates.get(minimum) !== price)) return [];
    rates.set(minimum, price);
  }
  if (!rates.has(0)) return [];
  return [...rates].map(([minimum, price]) => ({ minimum, price })).sort((a, b) => a.minimum - b.minimum);
}

export function validPlans(plans: SavingsPlanRate[]): SavingsPlanRate[] {
  return plans.filter((plan, index) => Number.isFinite(plan.retailPrice) && plan.retailPrice > 0 &&
    plans.findIndex(p => p.term === plan.term) === index &&
    plans.every(p => p.term !== plan.term || p.retailPrice === plan.retailPrice));
}
