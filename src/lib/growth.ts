import { renewalAt } from "./pricing/renewals";
import type { UpfrontTerm } from "./pricing/types";

export const GROWTH_YEARS = [1, 3, 5] as const;

export type GrowthYear = {
  year: number;
  /** Monthly cost in the last month of that year. */
  monthlyAtEnd: number;
  /** Spend within that year alone. */
  yearSpend: number;
  /** Spend from month one to the end of that year, including renewals of known commitments. */
  cumulative: number;
};

/** Monthly cost growing by `growthPct` a year, compounded monthly, over 1, 3 and 5 years. */
export function growthProjection(monthly: number, growthPct: number, upfront = 0, terms?: readonly UpfrontTerm[], fixedMonthly = 0): GrowthYear[] {
  const rate = Math.max(-0.99, growthPct / 100);
  const monthAt = (index: number) => fixedMonthly + (monthly - fixedMonthly) * Math.pow(1 + rate, index / 12);
  // For imports with no term information, keep the one-off amount in the
  // cumulative figure. For sheets, include each purchase in its own year.
  const firstPurchase = terms?.reduce((sum, term) => sum + term.amount, 0) ?? 0;
  const spendByYear: number[] = [];
  for (let year = 0; year < 5; year += 1) {
    let spend = year === 0 ? firstPurchase : 0;
    for (let month = year * 12; month < year * 12 + 12; month += 1) spend += monthAt(month) + renewalAt(terms, month);
    spendByYear.push(spend);
  }
  return GROWTH_YEARS.map((year) => {
    const cumulative = upfront - firstPurchase + spendByYear.slice(0, year).reduce((sum, value) => sum + value, 0);
    return { year, monthlyAtEnd: monthAt(year * 12 - 1), yearSpend: spendByYear[year - 1], cumulative };
  });
}
