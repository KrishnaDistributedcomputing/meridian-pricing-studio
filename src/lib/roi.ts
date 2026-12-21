import { renewalAt } from "./pricing/renewals";
import type { RoiApproach, RoiChoices, RoiHosting, UpfrontTerm } from "./pricing/types";

/** The figures the engine works from, in one currency, monthly unless named otherwise. */
export type RoiInputs = {
  currentInfra: number;
  currentFacilities: number;
  currentLicensing: number;
  currentOps: number;
  azureOps: number;
  oneTimeCost: number;
  overlapMonths: number;
  refreshAvoided: number;
  refreshMonth: number;
  monthlyBenefit: number;
  benefitConfidencePct: number;
  discountPct: number;
};

/**
 * Typical split of today's running cost by where it runs. Working assumptions for a first pass,
 * shown to the user and replaceable by their own figures.
 */
export const HOSTING_SPLIT: Record<RoiHosting, { label: string; infra: number; facilities: number; licensing: number; ops: number }> = {
  onprem: { label: "Our own datacenter", infra: 0.4, facilities: 0.15, licensing: 0.2, ops: 0.25 },
  colo: { label: "A colocation facility", infra: 0.4, facilities: 0.2, licensing: 0.2, ops: 0.2 },
  hosted: { label: "A hosting provider", infra: 0.65, facilities: 0, licensing: 0.15, ops: 0.2 },
  cloud: { label: "Another cloud", infra: 0.65, facilities: 0, licensing: 0.15, ops: 0.2 },
};

/** Typical one-time cost of the move as a share of a year of today's running cost. */
export const APPROACH_COST: Record<RoiApproach, { label: string; share: number; note: string }> = {
  rehost: { label: "Rehost (lift and shift)", share: 0.15, note: "Move as is to Azure VMs." },
  replatform: { label: "Replatform", share: 0.35, note: "Move to managed services, such as Azure SQL or App Service, with small changes." },
  refactor: { label: "Refactor", share: 0.75, note: "Rework the application for containers, serverless or PaaS." },
};

export function typicalOneTimeCost(choices: Pick<RoiChoices, "currentMonthly" | "approach">): number {
  return Math.round(choices.currentMonthly * 12 * APPROACH_COST[choices.approach].share);
}

/** A refresh is typically about three years of the hardware share of the running cost. */
export function typicalRefreshCost(choices: Pick<RoiChoices, "currentMonthly" | "hosting">): number {
  return Math.round(choices.currentMonthly * HOSTING_SPLIT[choices.hosting].infra * 36);
}

export function hostingHasRefresh(hosting: RoiHosting): boolean {
  return hosting === "onprem" || hosting === "colo";
}

/** Turns the calculator's choices into the engine's figures. */
export function roiInputsFrom(choices: RoiChoices): RoiInputs {
  const split = HOSTING_SPLIT[choices.hosting];
  const current = choices.currentMonthly;
  const refresh = hostingHasRefresh(choices.hosting) && choices.refreshYear > 0;
  return {
    currentInfra: current * split.infra,
    currentFacilities: current * split.facilities,
    currentLicensing: current * split.licensing,
    currentOps: current * split.ops,
    azureOps: current * split.ops * (1 - choices.opsSavingPct / 100),
    oneTimeCost: choices.oneTimeCost ?? typicalOneTimeCost(choices),
    overlapMonths: choices.overlapMonths,
    refreshAvoided: refresh ? choices.refreshCost ?? typicalRefreshCost(choices) : 0,
    // Halfway through the year it falls due.
    refreshMonth: refresh ? choices.refreshYear * 12 - 6 : 1,
    monthlyBenefit: current * (choices.benefitPct / 100),
    benefitConfidencePct: choices.benefitConfidencePct,
    discountPct: choices.discountPct,
  };
}

/**
 * Return on investment of moving a workload to Azure, built the way a cloud migration business case is:
 *
 * - Compare two whole scenarios over the same period: stay as you are (full TCO, including the hardware refresh
 *   that would come due) against move to Azure (Azure spend, the staff to run it, and the one-time cost).
 * - The move is not instant: during the overlap Azure ramps up while the current estate still runs and is paid for.
 * - Hard savings and soft benefits are kept apart; soft benefits count only at the confidence given.
 * - Results are given as net gain, ROI, payback, NPV at the cost of capital, and IRR, over 1, 3 and 5 years,
 *   with a range for Azure costing 20% less or more than estimated.
 *
 * Both scenarios grow by the same yearly rate, compounded monthly. Money is in one currency throughout.
 */

export const ROI_YEARS = [1, 3, 5] as const;
const MONTHS = 60;

export type RoiYear = {
  year: number;
  /** Stay as you are: current TCO plus any refresh due in the period. */
  stayTotal: number;
  /** Move to Azure: one-time cost, upfront reservations, Azure, Azure operations and the overlap. */
  moveTotal: number;
  /** stayTotal less moveTotal. */
  hardSavings: number;
  /** Soft benefits counted at their confidence. */
  benefits: number;
  /** Hard savings plus counted benefits. */
  netGain: number;
  /** Net gain over the investment, percent. Null with no investment. */
  roiPct: number | null;
  /** Net gain with each month discounted to today at the cost of capital. */
  npv: number;
};

export type RoiResult = {
  years: RoiYear[];
  /** Month in which the running net gain first turns positive; null if not within five years. */
  paybackMonth: number | null;
  /** Yearly internal rate of return over five years, percent; null when it has no meaningful value. */
  irrPct: number | null;
  /** What the move costs before it pays back: one-time cost, upfront and paying for both estates in the overlap. */
  investment: number;
  /** Current TCO a month today. */
  currentMonthly: number;
  /** Azure plus Azure operations a month once fully moved, today. */
  azureRunMonthly: number;
  /** Five-year NPV if Azure costs 20% less (low) or 20% more (high) than estimated. */
  sensitivity: { low: number; high: number };
};

export function currentMonthlyTco(inputs: RoiInputs): number {
  return inputs.currentInfra + inputs.currentFacilities + inputs.currentLicensing + inputs.currentOps;
}

type Flows = { stay: number[]; move: number[]; benefit: number[]; renewals: number[]; upfrontNow: number; overlapCost: number };

function flows(azureMonthly: number, azureUpfront: number, inputs: RoiInputs, growthPct: number, terms?: readonly UpfrontTerm[], fixedMonthly = 0): Flows {
  const growth = Math.max(-0.99, growthPct / 100);
  const current = currentMonthlyTco(inputs);
  const confidence = Math.min(100, Math.max(0, inputs.benefitConfidencePct)) / 100;
  const overlap = Math.max(0, Math.round(inputs.overlapMonths));
  const stay: number[] = [];
  const move: number[] = [];
  const benefit: number[] = [];
  const renewals: number[] = [];
  let overlapCost = 0;
  for (let month = 0; month < MONTHS; month += 1) {
    const factor = Math.pow(1 + growth, month / 12);
    const ramp = overlap > 0 ? Math.min(1, (month + 1) / overlap) : 1;
    const refresh = inputs.refreshAvoided > 0 && month + 1 === inputs.refreshMonth ? inputs.refreshAvoided : 0;
    const stillRunning = month < overlap ? current * factor : 0;
    overlapCost += stillRunning;
    stay.push(current * factor + refresh);
    const renewal = renewalAt(terms, month);
    renewals.push(renewal);
    move.push(fixedMonthly + ((azureMonthly - fixedMonthly) * factor + inputs.azureOps) * ramp + stillRunning + renewal);
    benefit.push(inputs.monthlyBenefit * confidence * ramp);
  }
  return { stay, move, benefit, renewals, upfrontNow: inputs.oneTimeCost + azureUpfront, overlapCost };
}

// A renewal is due at the beginning of its month. Discount it at that
// boundary, but only if the projected horizon includes the renewed term.
function discountedFlows(run: Flows, months: number): number[] {
  return run.stay.slice(0, months).map((stay, index) => {
    const nextPayment = index + 1 < months ? run.renewals[index + 1] : 0;
    return stay - run.move[index] + run.benefit[index] + run.renewals[index] - nextPayment;
  });
}

function npvOf(cash: number[], upfront: number, yearlyRate: number): number {
  const monthly = Math.pow(1 + yearlyRate, 1 / 12);
  return cash.reduce((sum, value, month) => sum + value / Math.pow(monthly, month + 1), -upfront);
}

/** Yearly IRR by bisection on monthly cash flows; null unless the flows change sign once in a way that has a root. */
function irrOf(cash: number[], upfront: number): number | null {
  const total = cash.reduce((sum, value) => sum + value, -upfront);
  if (upfront <= 0 || total <= 0) return null;
  let low = -0.99;
  let high = 100;
  if (npvOf(cash, upfront, high) > 0) return null;
  for (let step = 0; step < 200; step += 1) {
    const mid = (low + high) / 2;
    if (npvOf(cash, upfront, mid) > 0) low = mid;
    else high = mid;
  }
  return ((low + high) / 2) * 100;
}

export function roiProjection(azureMonthly: number, azureUpfront: number, inputs: RoiInputs, growthPct = 0, terms?: readonly UpfrontTerm[], fixedMonthly = 0): RoiResult {
  const discount = Math.max(0, inputs.discountPct) / 100;
  const run = flows(azureMonthly, azureUpfront, inputs, growthPct, terms, fixedMonthly);
  const cash = run.stay.map((stay, month) => stay - run.move[month] + run.benefit[month]);
  const investment = run.upfrontNow + run.overlapCost;

  let running = -run.upfrontNow;
  let paybackMonth: number | null = null;
  cash.forEach((value, month) => {
    running += value;
    if (paybackMonth == null && running >= 0) paybackMonth = month + 1;
  });

  const sum = (values: number[], months: number) => values.slice(0, months).reduce((total, value) => total + value, 0);
  const years = ROI_YEARS.map((year): RoiYear => {
    const months = year * 12;
    const stayTotal = sum(run.stay, months);
    const moveTotal = run.upfrontNow + sum(run.move, months);
    const hardSavings = stayTotal - moveTotal;
    const benefits = sum(run.benefit, months);
    const netGain = hardSavings + benefits;
    return {
      year,
      stayTotal,
      moveTotal,
      hardSavings,
      benefits,
      netGain,
      roiPct: investment > 0 ? (netGain / investment) * 100 : null,
      npv: npvOf(discountedFlows(run, months), run.upfrontNow, discount),
    };
  });

  const fiveYearNpv = (scale: number) => {
    const scaledTerms = terms?.map(term => ({ ...term, amount: term.amount * scale }));
    const scaled = flows(azureMonthly * scale, azureUpfront * scale, inputs, growthPct, scaledTerms, fixedMonthly * scale);
    const scaledCash = discountedFlows(scaled, MONTHS);
    return npvOf(scaledCash, scaled.upfrontNow, discount);
  };

  return {
    years,
    paybackMonth,
    irrPct: irrOf(discountedFlows(run, MONTHS), run.upfrontNow),
    investment,
    currentMonthly: currentMonthlyTco(inputs),
    azureRunMonthly: azureMonthly + inputs.azureOps + (terms?.reduce((sum, term) => sum + term.amount / term.months, 0) ?? 0),
    sensitivity: { low: fiveYearNpv(0.8), high: fiveYearNpv(1.2) },
  };
}
