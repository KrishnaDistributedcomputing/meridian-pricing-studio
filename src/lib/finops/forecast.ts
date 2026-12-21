import { renewalAt } from "../pricing/renewals";
import { costSheet } from "../pricing/engine";
import type { EstimateDocument, FinopsPlan, SheetCost } from "../pricing/types";
import { addMonths, planOf } from "./plan";

export type ForecastMonth = {
  index: number;
  key: string;
  label: string;
  /** Cash out this month: usage, monthly commitments, upfront reservations and support. */
  total: number;
  upfront: number;
  cumulative: number;
  status: "ok" | "alert" | "over";
  byGroup: Record<string, number>;
};

export type Forecast = {
  months: ForecastMonth[];
  /** Full run rate once every wave has landed, before growth. */
  steadyState: number;
  /** Net monthly commitments and support at full run rate. */
  fixedMonthly: number;
  peak: ForecastMonth | null;
  total: number;
  years: { label: string; total: number }[];
  firstAlert: ForecastMonth | null;
  firstOverrun: ForecastMonth | null;
  budget: number;
  alertAt: number;
};

/** How much of a wave is running in a month: nothing before it starts, then a straight ramp to 100%. */
export function rampShare(month: number, startOffset: number, rampMonths: number): number {
  if (month < startOffset) return 0;
  const ramp = Math.max(1, rampMonths);
  return Math.min(1, (month - startOffset + 1) / ramp);
}

export function forecast(doc: EstimateDocument, cost?: SheetCost, planOverride?: FinopsPlan): Forecast {
  const plan = planOverride ?? planOf(doc);
  const sheet = cost ?? costSheet(doc);
  const waves = new Map(plan.waves.map((wave) => [wave.group, wave]));
  const growth = plan.growthPctPerYear / 100;
  const budget = plan.monthlyBudget;
  const alertAt = budget > 0 ? (budget * plan.alertPct) / 100 : 0;
  const months: ForecastMonth[] = [];
  let cumulative = 0;

  for (let month = 0; month < plan.horizonMonths; month += 1) {
    const growthFactor = Math.pow(1 + growth, month / 12);
    const byGroup: Record<string, number> = Object.create(null);
    let total = 0;
    let upfront = 0;
    doc.items.forEach((line, index) => {
      const lineCost = sheet.lines[index];
      if (!lineCost || lineCost.unpriced) return;
      const key = line.group || "Untagged";
      const wave = waves.get(key);
      const start = wave?.startOffset ?? 0;
      const share = rampShare(month, start, wave?.rampMonths ?? 1);
      // A monthly commitment begins at the wave start just like a prepaid
      // reservation. Only consumption and runtime licences ramp or grow.
      const fixed = lineCost.fixedMonthly ?? 0;
      let amount = (month >= start ? fixed : 0) + (lineCost.monthly - fixed) * share * growthFactor;
      // Upfront reservations are paid once, in the month the wave starts, and again at renewal.
      if (lineCost.upfront > 0 && month >= start) {
        const payment = month === start ? lineCost.upfront : renewalAt(lineCost.upfrontTerms, month - start);
        amount += payment;
        upfront += payment;
      }
      if (amount === 0) return;
      byGroup[key] = (byGroup[key] ?? 0) + amount;
      total += amount;
    });
    if (sheet.supportMonthly > 0) {
      byGroup.Support = (byGroup.Support ?? 0) + sheet.supportMonthly;
      total += sheet.supportMonthly;
    }
    cumulative += total;
    const { key, label } = addMonths(plan.startMonth, month);
    const status = budget > 0 && total > budget ? "over" : budget > 0 && total >= alertAt ? "alert" : "ok";
    months.push({ index: month, key, label, total, upfront, cumulative, status, byGroup });
  }

  const years: { label: string; total: number }[] = [];
  for (let start = 0; start < months.length; start += 12) {
    years.push({ label: `Year ${start / 12 + 1}`, total: months.slice(start, start + 12).reduce((sum, month) => sum + month.total, 0) });
  }
  const peak = months.reduce<ForecastMonth | null>((best, month) => (!best || month.total > best.total ? month : best), null);
  return {
    months,
    steadyState: sheet.monthly,
    fixedMonthly: sheet.lines.reduce((sum, line) => sum + (line.fixedMonthly ?? 0), sheet.supportMonthly),
    peak,
    total: cumulative,
    years,
    firstAlert: months.find((month) => month.status !== "ok") ?? null,
    firstOverrun: months.find((month) => month.status === "over") ?? null,
    budget,
    alertAt,
  };
}

/** Workload groups on the sheet, largest first, for building migration waves. */
export function workloadGroups(doc: EstimateDocument, cost?: SheetCost): { group: string; monthly: number; lines: number }[] {
  const sheet = cost ?? costSheet(doc);
  const map = new Map<string, { group: string; monthly: number; lines: number }>();
  doc.items.forEach((line, index) => {
    const key = line.group || "Untagged";
    const row = map.get(key) ?? { group: key, monthly: 0, lines: 0 };
    row.monthly += sheet.lines[index]?.unpriced ? 0 : (sheet.lines[index]?.monthly ?? 0);
    row.lines += 1;
    map.set(key, row);
  });
  return [...map.values()].sort((a, b) => b.monthly - a.monthly);
}
