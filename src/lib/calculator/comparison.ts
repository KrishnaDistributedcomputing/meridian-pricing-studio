import type { PlanOption } from "../commitment-plan";
import { discountFactor, tieredCost } from "../pricing/engine";
import type { Comparison, QuoteState, RatePart, Scenario, Terms } from "./types";

export const MODELS: PlanOption[] = ["payg", "ri-1", "ri-3", "sp-1", "sp-3"];
const RATES = { "ri-1": "ri1", "ri-3": "ri3", "sp-1": "sp1", "sp-3": "sp3" } as const;

export function comparisonCharge(part: RatePart, model: PlanOption, terms: Terms) {
  const rate = model !== "payg" && part.flexible ? part[RATES[model]] : undefined;
  const matched = rate != null && Number.isFinite(rate) && rate >= 0;
  const committed = matched && !part.exportedPayg?.includes(model);
  const list = matched ? rate : part.payg;
  const factor = committed && !terms.discountCommitments ? 1 : discountFactor(terms.discountPct);
  return { matched, committed, list, monthly: list * factor };
}

function scenarios(parts: RatePart[], terms: Terms, workbook = false): Scenario[] {
  const factor = discountFactor(terms.discountPct);
  const baseline = parts.reduce((sum, part) => sum + part.payg * factor, 0);
  const eligible = parts.filter((part) => part.flexible).length;
  return MODELS.map((model) => {
    let list = 0;
    let monthly = 0;
    let covered = 0;
    for (const part of parts) {
      const charge = comparisonCharge(part, model, terms);
      if (charge.matched) covered++;
      list += charge.list;
      monthly += charge.monthly;
    }
    // An incomplete export cannot borrow a missing line from the PAYG file.
    const priced = parts.length > 0 && (model === "payg" || (workbook ? covered === parts.length : covered > 0));
    return {
      model, covered, eligible, list: priced ? list : null, monthly: priced ? monthly : null,
      saving: priced ? baseline - monthly : null,
    };
  });
}

// Apply free and volume tiers once per meter across all price requests. Allocate
// the result by usage so moving or splitting a line never changes its share.
export function poolUsage(states: QuoteState[]): QuoteState[] {
  const groups = new Map<string, { units: number; schedule: string; conflict: boolean }>();
  for (const state of states) {
    for (const { pool } of state.quote?.parts ?? []) {
      if (!pool) continue;
      const schedule = JSON.stringify(pool.tiers);
      const group = groups.get(pool.meter) ?? { units: 0, schedule, conflict: false };
      group.units += pool.units;
      group.conflict ||= group.schedule !== schedule;
      groups.set(pool.meter, group);
    }
  }
  return states.map((state) => {
    const quote = state.quote;
    if (!quote?.parts.some((p) => p.pool)) return state;
    if (quote.parts.some((p) => p.pool && groups.get(p.pool.meter)?.conflict)) {
      return { error: "Rates changed between lines. Refresh prices to use a single tier schedule." };
    }
    const parts = quote.parts.map((p) => {
      if (!p.pool) return p;
      const { meter, units, tiers } = p.pool;
      const total = groups.get(meter)!.units;
      if (!total || total === units) return p;
      return { ...p, payg: tieredCost(total, tiers) * (units / total) };
    });
    return { ...state, quote: { ...quote, parts } };
  });
}

export function compare(states: QuoteState[], terms: Terms, currency: string): Comparison {
  const checked: QuoteState[] = states.map((state) => {
    if (state.quote && (state.quote.currency !== currency || !state.quote.parts.length ||
        state.quote.parts.some((p) => !Number.isFinite(p.payg) || p.payg < 0))) {
      return { error: "This price needs to be refreshed." };
    }
    return state;
  });
  const workbook = checked.some((state) => state.quote?.source === "workbook");
  const lines = poolUsage(checked).map((state) => ({ state, scenarios: scenarios(state.quote?.parts ?? [], terms, workbook) }));
  // Build mixed scenarios from the original parts, never partial totals or sums of rounded display values.
  const parts = lines.every((item) => item.state.quote) ? lines.flatMap((item) => item.state.quote!.parts) : [];
  return { terms, lines, scenarios: scenarios(parts, terms, workbook) };
}

// Keep the requested term during a refresh. Fall back visibly when the full
// baseline is priced but the requested commitment is no longer available.
export function selectedScenario(data: Comparison, requested: PlanOption) {
  const baseline = data.scenarios[0];
  const requestedCost = data.scenarios.find(s => s.model === requested);
  return requestedCost && (requestedCost.monthly != null || baseline.monthly == null) ? requestedCost : baseline;
}

export function scenarioLine(data: Comparison, index: number, option: PlanOption) {
  const line = data.lines[index];
  const match = line.scenarios.find(s => s.model === option);
  return match?.monthly != null || data.basis ? match : line.scenarios[0];
}

export function quoteProblem(data: Comparison, requested: PlanOption) {
  const scenario = data.scenarios.find(item => item.model === requested);
  if (data.lines.some(line => line.state.quote?.source === "stale")) return "Refresh stale prices in Compare before downloading a quote.";
  if (scenario?.monthly == null || !data.lines.length || data.lines.some(line => !line.state.quote || line.state.error)) {
    return "Choose a fully priced option in Compare to download a quote.";
  }
  if (data.basis && (!data.basis.files[requested] || data.lines.some(({state}, i) =>
    state.quote?.source !== "workbook" || scenarioLine(data, i, requested)?.monthly == null))) {
    return "Load the matching calculator export to quote this option.";
  }
  if (!(scenario.monthly > 0) || !Number.isFinite(scenario.monthly)) return "A quote needs a positive monthly total.";
  return "";
}
