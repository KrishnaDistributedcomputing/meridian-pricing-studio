import type { CostModel } from "./types";
import { azureCalculator, workflowTarget, exampleCurrency, type ScenarioId, type workflow } from "../meridian-workflow";

import type { Runbook } from "../architecture/runbooks/types";
import type { CurrencyCode } from "../pricing/types";
export { exampleCurrency };

// Public examples are named, bounded presets. Private edits stay out of URLs.
// Both pages use the same starting quantities and change just one input.
type Example = {
  base: Record<string, number>;
  change: Runbook["scenario"];
};
const presets = new Map<string, Example>([
  ["expressroute", {base: {"ExpressRoute circuits":2}, change: {
    index:0, value:1, name:"Compare one circuit with two", rationale:"Remove one circuit for a cost comparison. This loses site diversity. Gateway and traffic stay fixed, and carrier fees remain separate."}}],
  ["avd", {base: {"Session hosts":20, "Profile storage (GB)":2000}, change: {
    index:0, value:16, name:"Model a smaller pool", rationale:"Compare 20 reserved hosts with 16 at the same profile capacity. Verify concurrency and failover capacity before reducing the pool."}}],
  ["serverless-api", {base: {"API calls (millions)":5}, change: {
    index:1, value:10, name:"Double request volume", rationale:"Compare five million calls with ten million. Keep the event fan-out and provisioned throughput fixed, then check peak capacity."}}],
  ["aks-prod", {base: {"AKS application nodes":6, "Internet egress (GB)":2000}, change: {
    index:0, value:8, name:"Allow for two more application nodes", rationale:"Compare six nodes with eight, including OS disks. Keep three system nodes, four persistent volumes, Redis and 2,000 GB of egress fixed."}}],
  ["ai-rag", {base: {"Orchestration VMs":3, "Document storage (TB)":4}, change: {
    index:0, value:2, name:"Add a second T4 inference VM", rationale:"Keep the three orchestration VMs and 4 TB corpus fixed. Review any extra transfer separately."}}],
  ["canada-dr", {base: {"Primary servers":4,"Replication traffic (GB)":1000}, change: {
    index:0, value:4, name:"Double warm standby capacity", rationale:"Compare two standby hosts with four. Keep the four primary hosts and 1,000 GB of replication traffic unchanged."}}],
]);

export function demoQuantities(model: CostModel, fromAbout: boolean) {
  const values = fromAbout ? presets.get(model.id)?.base : undefined;
  return model.inputs.map(i => String(values?.[i.label] ?? i.initial));
}

export function sampleModel<T extends CostModel>(model:T, fromAbout:boolean):T {
  if(!fromAbout || !presets.has(model.id)) return model;
  const start=demoQuantities(model,true);
  return {...model,inputs:model.inputs.map((i,k)=>({...i,initial:Number(start[k])}))};
}

export function suggestion(id:string, fromAbout:boolean, fallback:Runbook["scenario"]) {
  return (fromAbout && presets.get(id)?.change) || fallback;
}

export function sampleQuery(id:string, currency?:CurrencyCode) {
  const params=new URLSearchParams();
  if(id==="aks-prod") params.set("region","westeurope");
  if(presets.has(id)) params.set("sample","about");
  if(currency) params.set("currency",currency);
  return params.size ? "?"+params : "";
}

export function designUrl(id:string, currency?:CurrencyCode) {
  return "/architectures/"+id+sampleQuery(id,currency);
}

export function demoUrl(id:string, currency?:CurrencyCode) {
  return "/demo?model="+encodeURIComponent(id)+sampleQuery(id,currency).replace("?","&")+"#costing";
}

/** Keep published choices on internal links. Never add parameters to external sites. */
export function walkthroughLink(href: string, id: string, currency?: CurrencyCode) {
  const [path,hash] = href.split("#");
  const suffix = hash ? "#"+hash : "";
  if (path.split("?")[0] === "/architectures/"+id) return designUrl(id,currency)+suffix;
  if (!currency) return href;
  if (path.startsWith("/?model=")) return path+"&currency="+currency+suffix;
  if (path.startsWith("/pricing-by-service?")) return href.replace(/currency=[A-Z]{3}/,"currency="+currency);
  return href;
}

/** Only the six narrated presets have planner prompts. Keep other models
 * on their matching public pages instead of opening an unrelated preset. */
export function stepAction(step: (typeof workflow)[number], model: { id: string; featured?: ScenarioId }) {
  if (step.id === "design") return { href: designUrl(model.id, exampleCurrency(model.id)), text: step.action };
  if (model.featured) return { href: workflowTarget(step.id, model.featured), text: step.action };
  const architecture = "/architectures/" + model.id;
  switch (step.id) {
    case "workload": return { href: "/?model=" + model.id + "#cost-models", text: "Edit workload inputs" };
    case "rates": return { href: architecture + "#costs", text: "Check the cost breakdown" };
    case "estimate": return { href: demoUrl(model.id), text: "Compare this change in USD" };
    case "calculator": return { href: azureCalculator, text: step.action };
    case "baseline": return { href: "/estimates", text: step.action };
    case "plan": return { href: architecture + "#recovery", text: "Review the recovery plan" };
  }
}
