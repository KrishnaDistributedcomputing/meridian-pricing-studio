import type { CostModel } from "./types";
import { regionLabel } from "../azure/regions";

// Public cloud deployment options checked 2026-12-21. A retail meter alone
// is insufficient evidence that this version of a model can be deployed.
export const apimSource = "https://learn.microsoft.com/en-us/azure/api-management/api-management-region-availability";
export const foundrySource = "https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure-region-availability?pivots=standard";
const ids = (list:string) => new Set(list.trim().split(/\s+/));
const standard = ids(`
  australiacentral australiaeast australiasoutheast brazilsouth canadacentral canadaeast centralindia centralus
  denmarkeast eastasia eastus eastus2 francecentral francesouth germanywestcentral germanynorth indonesiacentral
  israelnorthwest italynorth japaneast japanwest koreacentral malaysiawest newzealandnorth northcentralus
  northeurope norwayeast polandcentral southafricanorth southcentralus southindia southeastasia spaincentral
  swedencentral switzerlandnorth switzerlandwest uaecentral uaenorth uksouth ukwest westeurope westus westus2 westus3`);
const premium = new Set([...standard].filter(id =>
  !["denmarkeast","indonesiacentral","israelnorthwest","northeurope","westus"].includes(id)));
const globalStandard = ids(`
  brazilsouth canadaeast centralus eastus eastus2 northcentralus southcentralus westus westus3
  francecentral germanywestcentral italynorth norwayeast polandcentral spaincentral swedencentral
  switzerlandnorth uksouth westeurope australiaeast japaneast koreacentral southeastasia southindia
  southafricanorth uaenorth`);
const embeddings = new Set([...globalStandard, "canadacentral","northeurope","switzerlandwest"]);
const gpt4o = new Set([...globalStandard].filter(id => id !== "southeastasia"));

type Requirement = { name:string; regions:Set<string>; source:string };
const apim = (tier:string): Requirement => ({
  name:"API Management " + tier + " v2", regions:tier === "Premium" ? premium : standard, source:apimSource,
});
const model = (name:string, regions = globalStandard): Requirement => ({name:name+" Global Standard", regions, source:foundrySource});
const requirements = new Map<string,Requirement[]>([
  ["tenant-gateway",[apim("Standard"), model("GPT-5 mini")]],
  ["ai-agents",[apim("Standard"), model("GPT-5 and GPT-5 mini")]],
  ["ai-ptu",[apim("Premium"), model("GPT-4.1 spillover")]],
  ["ai-gpu-aks",[apim("Basic")]],
  ["ai",[model("GPT-4o (2024-11-20)",gpt4o)]],
  ["ai-copilot",[model("GPT-5 and GPT-5 mini"),model("text-embedding-3-large",embeddings)]],
  ["ai-docs",[model("GPT-4.1 mini")]],
  ["ai-contact-center",[model("GPT-4.1 mini")]],
  ["ai-content",[model("GPT-4.1 nano")]],
  ["ai-search",[model("text-embedding-3-small",embeddings)]],
]);

export function regionRequirements(id:string) { return requirements.get(id) ?? []; }

export function excludedServices(id:string, region:string) {
  return regionRequirements(id).filter(item => !item.regions.has(region)).map(item => item.name);
}

export function placementIssue(model: Pick<CostModel,"id"|"region">) {
  const missing = excludedServices(model.id,model.region);
  if (!missing.length) return "";
  return regionLabel(model.region) + " is outside Microsoft’s published regions for " + missing.join(" and ") +
    ". Select a region listed for this design, such as East US. Your selection has not been changed.";
}

export type RegionalCoverage = {
  id:string;
  fetchedAt:string;
  primary: Record<string,string[]>;
  secondary: Record<string,string[]>;
  checks: {primary: string[]; secondary: string[]};
};
