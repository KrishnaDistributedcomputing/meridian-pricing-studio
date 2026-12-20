import { controlInputs } from "../cost-models/controls";
import type { CostModel, ModelQuote } from "../cost-models/types";
import { toCsv } from "../format";

export function extraComponents(values: number[], model: CostModel, roles: string[]) {
  const logsIncluded = roles.some(role => role.startsWith("Log Analytics ingestion"));
  return controlInputs.filter((_, index) => values[model.inputs.length + index] > 0 && (index !== 2 || !logsIncluded));
}

/** Check the complete bill before changing any displayed component, including a zero-rate one. */
export function matchesQuote(quote: ModelQuote | undefined, model: CostModel, values: number[], roles: string[]): quote is ModelQuote {
  if (!quote || quote.id !== model.id || !Array.isArray(quote.values) || !Array.isArray(quote.lines) ||
      !["cache","live"].includes(quote.source) || !Number.isFinite(Date.parse(quote.pricedAt)) ||
      quote.values.length !== values.length || values.some((value,i) => value !== quote.values[i]) ||
      ![quote.annual,quote.monthly,quote.upfront].every(n => Number.isFinite(n) && n >= 0)) return false;
  const expected = new Set([...roles,...extraComponents(values,model,roles).map(item=>item.role)]);
  let total = 0;
  for (const line of quote.lines) {
    if (!line || !expected.delete(line.architectureRole) || !Number.isFinite(line.monthly) || line.monthly < 0) return false;
    total += line.monthly;
  }
  return !expected.size && Math.abs(total - quote.monthly) < .00001 && Math.abs(quote.annual - 12 * quote.monthly) < .0001;
}

export function changedCharges(current: ModelQuote, next: ModelQuote) {
  const before = new Map(current.lines.map(line=>[line.architectureRole,line]));
  const after = new Map(next.lines.map(line=>[line.architectureRole,line]));
  return [...new Set([...before.keys(),...after.keys()])].flatMap(role=>{
    const a=before.get(role), b=after.get(role);
    return a && b && a.monthly===b.monthly && a.usage===b.usage ? [] :
      [{name:b?.role ?? a!.role, before:a?.monthly ?? 0, after:b?.monthly ?? 0}];
  });
}

export function quoteCsv(model: CostModel, quote: ModelQuote) {
  return toCsv([
    ["Architecture",model.title],["Currency","USD"],["Rate source",quote.source],["Oldest retail price",quote.pricedAt],
    ["Azure region",model.region],...(model.secondaryRegion ? [["Second region",model.secondaryRegion]] : []),
    ...model.assumptions.map(text=>["Baseline assumption",text]),
    ...quote.values.map((n,i)=>[model.inputs[i]?.label ?? controlInputs[i-model.inputs.length].label,n]),
    [],["Charge","Service","Region","Commitment","Detail","Unit calculation","Monthly USD"],
    ...quote.lines.map(line=>[line.role,line.service,line.region,line.commitment,line.detail,line.usage,line.monthly]),
    [],["Monthly USD",quote.monthly],["Annual USD",quote.annual],["Upfront USD",quote.upfront],
  ]);
}
