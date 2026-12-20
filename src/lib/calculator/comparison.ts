import type { PlanOption } from "../commitment-plan";
import { discountFactor } from "../pricing/engine";
import type { Comparison, QuoteState, RatePart, Scenario, Terms } from "./types";

export const MODELS: PlanOption[] = ["payg", "ri-1", "ri-3", "sp-1", "sp-3"];
const RATES = { "ri-1": "ri1", "ri-3": "ri3", "sp-1": "sp1", "sp-3": "sp3" } as const;

function scenarios(parts: RatePart[], terms: Terms): Scenario[] {
  const factor = discountFactor(terms.discountPct);
  const baseline = parts.reduce((sum, part) => sum + part.payg * factor, 0);
  const eligible = parts.filter((part) => part.flexible).length;
  return MODELS.map((model) => {
    let list = 0;
    let monthly = 0;
    let covered = 0;
    for (const part of parts) {
      const rate = model !== "payg" && part.flexible ? part[RATES[model]] : undefined;
      if (rate != null && Number.isFinite(rate) && rate >= 0) {
        covered++;
        list += rate;
        monthly += rate * (terms.discountCommitments ? factor : 1);
      } else {
        // A commitment never replaces an unrelated charge, such as Windows software.
        list += part.payg;
        monthly += part.payg * factor;
      }
    }
    const priced = parts.length > 0 && (model === "payg" || covered > 0);
    return {
      model, covered, eligible, list: priced ? list : null, monthly: priced ? monthly : null,
      saving: priced ? baseline - monthly : null,
    };
  });
}

export function compare(states: QuoteState[], terms: Terms, currency: string): Comparison {
  const lines = states.map((state) => {
    if (state.quote && (state.quote.currency !== currency || !state.quote.parts.length ||
        state.quote.parts.some((p) => !Number.isFinite(p.payg) || p.payg < 0))) {
      state = { error: "This price needs to be refreshed." };
    }
    return { state, scenarios: scenarios(state.quote?.parts ?? [], terms) };
  });
  // Build mixed scenarios from the original parts, never partial totals or sums of rounded display values.
  const parts = lines.every((item) => item.state.quote) ? lines.flatMap((item) => item.state.quote!.parts) : [];
  return { terms, lines, scenarios: scenarios(parts, terms) };
}
