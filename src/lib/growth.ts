export const GROWTH_YEARS = [1, 3, 5] as const;

export type GrowthYear = {
  year: number;
  /** Monthly cost in the last month of that year. */
  monthlyAtEnd: number;
  /** Spend within that year alone. */
  yearSpend: number;
  /** Spend from month one to the end of that year, with the upfront once. */
  cumulative: number;
};

/** Monthly cost growing by `growthPct` a year, compounded monthly, over 1, 3 and 5 years. */
export function growthProjection(monthly: number, growthPct: number, upfront = 0): GrowthYear[] {
  const rate = Math.max(-0.99, growthPct / 100);
  const monthAt = (index: number) => monthly * Math.pow(1 + rate, index / 12);
  let cumulative = upfront;
  const spendByYear: number[] = [];
  for (let year = 0; year < 5; year += 1) {
    let spend = 0;
    for (let month = year * 12; month < year * 12 + 12; month += 1) spend += monthAt(month);
    spendByYear.push(spend);
  }
  return GROWTH_YEARS.map((year) => {
    cumulative = upfront + spendByYear.slice(0, year).reduce((sum, value) => sum + value, 0);
    return { year, monthlyAtEnd: monthAt(year * 12 - 1), yearSpend: spendByYear[year - 1], cumulative };
  });
}
