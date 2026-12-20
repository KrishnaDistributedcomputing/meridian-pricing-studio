export type Runway = {
  /** Full-scale monthly PAYG cost, excluding setup. */
  monthly: number;
  fixedPct: number;
  upfront: number;
  /** Attempts per month at full demand. */
  target: number;
  startPct: number;
  rampMonths: number;
  successPct: number;
  /** Business contribution per successful outcome. */
  value: number;
};

export type OutcomeMonth = {
  month: number;
  demand: number;
  outcomes: number;
  staged: number;
  full: number;
  stagedCumulative: number;
  fullCumulative: number;
};

export type OutcomeProjection = {
  months: OutcomeMonth[];
  outcomes: number;
  staged: number;
  full: number;
  saved: number;
  stagedUnit: number | null;
  fullUnit: number | null;
  benefit: number;
  stagedNet: number;
  fullNet: number;
};

function amount(n: number) {
  return Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER;
}

/** Compare the same expected demand and successes under two provisioning schedules. */
export function projectOutcomes(input: Runway): OutcomeProjection | null {
  if (!input) return null;
  const { monthly, fixedPct, upfront, target, startPct, rampMonths, successPct, value } = input;
  if (![monthly, upfront, value].every(amount) ||
      ![fixedPct, startPct, successPct].every((p) => amount(p) && p <= 100) ||
      !Number.isSafeInteger(target) || target <= 0 ||
      !Number.isInteger(rampMonths) || rampMonths < 1 || rampMonths > 12) return null;

  const months: OutcomeMonth[] = [];
  const fixedCost = monthly * (fixedPct / 100);
  let staged = 0;
  let full = 0;
  let outcomes = 0;
  for (let month = 1; month <= 12; month++) {
    const fraction = month >= rampMonths ? 1 : (startPct + (100 - startPct) * (month - 1) / (rampMonths - 1)) / 100;
    // Fractional demand and successes are expectations. Round only for display.
    const demand = target * fraction;
    const successes = demand * (successPct / 100);
    const setup = month === 1 ? upfront : 0;
    const stagedCost = setup + (fraction === 1 ? monthly : fixedCost + (monthly - fixedCost) * fraction);
    const fullCost = setup + monthly;
    staged += stagedCost;
    full += fullCost;
    outcomes += successes;
    months.push({ month, demand, outcomes: successes, staged: stagedCost, full: fullCost,
      stagedCumulative: staged, fullCumulative: full });
  }

  const benefit = outcomes * value;
  const stagedUnit = outcomes > 0 ? staged / outcomes : null;
  const fullUnit = outcomes > 0 ? full / outcomes : null;
  if (![staged, full, outcomes, benefit, stagedUnit ?? 0, fullUnit ?? 0].every(amount)) return null;
  return { months, outcomes, staged, full, saved: full - staged, stagedUnit, fullUnit,
    benefit, stagedNet: benefit - staged, fullNet: benefit - full };
}
