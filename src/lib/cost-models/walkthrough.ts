import type { CostModel } from "./types";
import { azureCalculator, workflowTarget, type ScenarioId, type workflow } from "../meridian-workflow";

// The six narrated examples use specific quantities. Pass only the public
// sample ID in links. Apply those overrides to the editable side of the
// comparison while leaving the reference model and price API unchanged.
const presets = new Map<string, Record<string, number>>([
  ["expressroute", { "ExpressRoute circuits": 2 }],
  ["serverless-api", { "API calls (millions)": 5 }],
  ["aks-prod", { "AKS application nodes": 6, "Internet egress (GB)": 2000 }],
  ["ai-rag", { "Orchestration VMs": 3, "Document storage (TB)": 4 }],
  ["canada-dr", { "Primary servers": 4, "Replication traffic (GB)": 1000 }],
]);

export function demoUrl(id: string) {
  const params = new URLSearchParams({ model: id });
  if (id === "aks-prod") params.set("region", "westeurope");
  if (presets.has(id)) params.set("sample", "about");
  return "/demo?" + params + "#costing";
}

export function demoQuantities(model: CostModel, fromAbout: boolean) {
  const values = fromAbout ? presets.get(model.id) : undefined;
  return model.inputs.map(i => String(values?.[i.label] ?? i.initial));
}

/** Only the six narrated presets have planner prompts. Keep other models
 * on their matching public pages instead of opening an unrelated preset. */
export function stepAction(step: (typeof workflow)[number], model: { id: string; featured?: ScenarioId }) {
  if (model.featured) return { href: workflowTarget(step.id, model.featured), text: step.action };
  const architecture = "/architectures/" + model.id;
  switch (step.id) {
    case "workload": return { href: "/?model=" + model.id + "#cost-models", text: "Edit workload inputs" };
    case "design": return { href: architecture, text: step.action };
    case "rates": return { href: architecture + "#costs", text: "Check the cost breakdown" };
    case "estimate": return { href: demoUrl(model.id), text: "Compare this change in USD" };
    case "calculator": return { href: azureCalculator, text: step.action };
    case "baseline": return { href: "/estimates", text: step.action };
    case "plan": return { href: architecture + "#recovery", text: "Review the recovery plan" };
  }
}
