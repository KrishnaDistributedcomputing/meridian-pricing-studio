import { byWorkload } from "./expansion";
import { controlInputs } from "../cost-models/controls";
import type { CostModel, ModelQuote, StartingModel } from "../cost-models/types";
import { toCsv } from "../format";

// Each optional control needs a concrete source. The first index is the
// workload that requests private access and emits evidence. The second
// identifies the data or configuration that the recovery copy protects.
// Both indexes refer to the baseline diagram, independent of the quote order.
const controlSources: Record<string, [workload: number, recovery: number]> = {
  ...byWorkload(item => item.controlSources),
  "three-tier": [2, 3], avd: [0, 1], ai: [0, 1], "backup-archive": [0, 0],
  "private-app": [1, 2], "landing-zone": [0, 0], "ai-docs": [1, 4],
  "iot-streaming": [2, 3], "web-postgres": [1, 2], "windows-migration": [0, 5],
  "ai-copilot": [0, 3], "data-platform": [0, 0], "aks-prod": [1, 3],
  "dev-test": [2, 3], "ai-gpu-aks": [1, 2], "sql-ag": [0, 4],
  "serverless-api": [1, 3], "canada-dr": [0, 1], "ai-vision": [1, 2],
  ecommerce: [1, 4], aks: [1, 3], "hpc-batch": [1, 3], "ai-rag": [0, 3],
  "redis-cache": [0, 0], "web-active-active": [1, 2], "file-services": [1, 1],
  "ai-agents": [0, 4], "event-archive": [1, 2], "sap-hana": [1, 4],
  "branch-firewall": [1, 1], "ai-ptu": [0, 0], "blob-delivery": [0, 0],
  "build-runners": [0, 1], "ai-contact-center": [1, 4], "enterprise-bom": [0, 2],
  "ai-training": [1, 2], "tenant-gateway": [0, 3], "ai-mlops": [3, 1],
  "ai-content": [0, 0], "ai-search": [1, 3],
};

export function extraComponents(values: number[], model: StartingModel, roles: string[]) {
  const logsIncluded = roles.some(role => role === "Log Analytics" || role.startsWith("Log Analytics ingestion"));
  const [workload, recovery] = controlSources[model.id];
  const start = model.inputs.length - (model.withControls ? controlInputs.length : 0);
  return controlInputs
    .filter((_, index) => values[start + index] > 0 && (index !== 2 || !logsIncluded))
    .map(item => ({ ...item, parent: item.component === "Recovery copy" ? recovery : workload }));
}

/** Check the complete bill before changing any displayed component, including a zero-rate one. */
export function matchesQuote(quote: ModelQuote | undefined, model: StartingModel, values: number[], roles: string[] = Object.keys(model.meterSites), currency: string = "USD"): quote is ModelQuote {
  if (!quote || (quote.currency ?? "USD") !== currency || quote.id !== model.id || !Array.isArray(quote.values) || !Array.isArray(quote.lines) ||
      !["cache","live"].includes(quote.source) || !Number.isFinite(Date.parse(quote.pricedAt)) ||
      quote.values.length !== values.length || values.some((value,i) => value !== quote.values[i]) ||
      ![quote.annual,quote.monthly,quote.upfront].every(n => Number.isFinite(n) && n >= 0)) return false;
  const expected = new Set([...roles,...extraComponents(values,model,roles).map(item=>item.role)]);
  let total = 0;
  for (const line of quote.lines) {
    if (!line || !expected.delete(line.architectureRole) || !Number.isFinite(line.monthly) || line.monthly < 0) return false;
    const site = model.meterSites[line.architectureRole];
    const region = site === "global" || line.architectureRole === controlInputs[0].role ? "global"
      : site === "zone" ? "zone" + (model.id === "expressroute" ? values[5] : 1)
      : site === "secondary" ? model.secondaryRegion : model.region;
    if (!region || typeof line.region !== "string" || line.region.toLowerCase() !== region) return false;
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
  const currency = quote.currency ?? "USD";
  return toCsv([
    ["Architecture",model.title],["Currency",currency],["Rate source",quote.source],["Oldest retail price",quote.pricedAt],
    ["Azure region",model.region],...(model.secondaryRegion ? [["Second region",model.secondaryRegion]] : []),
    ...model.assumptions.map(text=>["Baseline assumption",text]),
    ...quote.values.map((n,i)=>[model.inputs[i]?.label ?? controlInputs[i-model.inputs.length].label,n]),
    [],["Charge","Service","Region","Commitment","Detail","Unit calculation","Monthly "+currency],
    ...quote.lines.map(line=>[line.role,line.service,line.region,line.commitment,line.detail,line.usage,line.monthly]),
    [],["Monthly "+currency,quote.monthly],["Annual "+currency,quote.annual],["Upfront "+currency,quote.upfront],
  ]);
}
