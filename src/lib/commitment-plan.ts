import type { CapacityRates } from "./capacity-core";

const HOURS = 730;

export type PlanOption = "payg" | "sp-1" | "ri-1" | "sp-3" | "ri-3";
export const PLAN_LABEL: Record<PlanOption, string> = {
  payg: "Pay as you go",
  "sp-1": "1-year savings plan",
  "ri-1": "1-year reservation",
  "sp-3": "3-year savings plan",
  "ri-3": "3-year reservation",
};

export const PLAN_SHORT: Record<PlanOption, string> = { payg: "PAYG", "sp-1": "1-yr savings plan", "ri-1": "1-yr reserved", "sp-3": "3-yr savings plan", "ri-3": "3-yr reserved" };

/** Whether a commitment's term fits capacity needed for `termMonths`. */
export function fitsTerm(option: PlanOption, termMonths: number): boolean {
  return option === "payg" || (option.endsWith("-1") ? termMonths >= 12 : termMonths >= 36);
}

export type PlanInput = { sku: string; region: string; quantity: number; termMonths: number; rates: CapacityRates | null };

export type PlanRow = {
  sku: string;
  region: string;
  quantity: number;
  /** The shortest term any request in the group needs; a commitment longer than this is not offered. */
  termMonths: number;
  monthly: Partial<Record<PlanOption, number>>;
  best: PlanOption;
  saving: number;
  savingPct: number;
  /** Months of pay-as-you-go spend that equal the reservation's full term cost: keep it longer than this. */
  breakEvenMonths: number | null;
};

/** Monthly cost of `quantity` VMs under each way of buying them. Reservation prices are for the whole term. */
export function monthlyOptions(rates: CapacityRates, quantity: number): Partial<Record<PlanOption, number>> {
  const out: Partial<Record<PlanOption, number>> = {};
  if (rates.payg != null) out.payg = rates.payg * HOURS * quantity;
  if (rates.sp1 != null) out["sp-1"] = rates.sp1 * HOURS * quantity;
  if (rates.sp3 != null) out["sp-3"] = rates.sp3 * HOURS * quantity;
  if (rates.ri1 != null) out["ri-1"] = (rates.ri1 * quantity) / 12;
  if (rates.ri3 != null) out["ri-3"] = (rates.ri3 * quantity) / 36;
  return out;
}

/**
 * Groups approved capacity by size and region and picks the cheapest commitment whose term fits
 * how long the capacity is needed (3-year options only for 36 months or more, 1-year for 12 or more).
 */
export function commitmentPlan(inputs: PlanInput[]): { rows: PlanRow[]; payg: number; planned: number } {
  const groups = new Map<string, PlanInput & { rates: CapacityRates }>();
  for (const input of inputs) {
    if (!input.rates || input.quantity <= 0) continue;
    const key = `${input.sku}|${input.region}`;
    const found = groups.get(key);
    if (found) groups.set(key, { ...found, quantity: found.quantity + input.quantity, termMonths: Math.min(found.termMonths, input.termMonths) });
    else groups.set(key, { ...input, rates: input.rates });
  }
  const rows: PlanRow[] = [];
  for (const group of groups.values()) {
    const monthly = monthlyOptions(group.rates, group.quantity);
    const allowed = (["payg", "sp-1", "ri-1", "sp-3", "ri-3"] as PlanOption[]).filter((option) => fitsTerm(option, group.termMonths));
    const priced = allowed.filter((option) => monthly[option] != null);
    if (!priced.length) continue;
    const best = priced.reduce((a, b) => ((monthly[b] as number) < (monthly[a] as number) ? b : a));
    const payg = monthly.payg ?? (monthly[best] as number);
    const saving = payg - (monthly[best] as number);
    const termTotal = best === "ri-1" ? (monthly[best] as number) * 12 : best === "ri-3" ? (monthly[best] as number) * 36 : null;
    rows.push({
      sku: group.sku,
      region: group.region,
      quantity: group.quantity,
      termMonths: group.termMonths,
      monthly,
      best,
      saving,
      savingPct: payg > 0 ? saving / payg : 0,
      breakEvenMonths: termTotal != null && monthly.payg ? Math.ceil(termTotal / monthly.payg) : null,
    });
  }
  rows.sort((a, b) => b.saving - a.saving);
  return {
    rows,
    payg: rows.reduce((sum, row) => sum + (row.monthly.payg ?? row.monthly[row.best] ?? 0), 0),
    planned: rows.reduce((sum, row) => sum + (row.monthly[row.best] ?? 0), 0),
  };
}
