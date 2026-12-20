import { designBudget } from "@/lib/architecture/catalog";
import { SITE_URL } from "@/lib/agent/site";
import { JsonLd } from "./json-ld";
import { ModelExplorer } from "./model-explorer";

// The public scenarios use the same example budgets as the 34 architecture pages.
// Only one named component changes at a time, with no live or customer rates here.
const definitions: [string, string, string, string, number, number][] = [
  ["three-tier", "Apps", "Web VMs", "Web servers", 2, 1],
  ["avd", "Infrastructure", "Session hosts", "Session hosts", 20, 5],
  ["ai", "AI", "GPT-4o responses", "Million input tokens, with 300k output per million", 5, 1],
  ["backup-archive", "Data", "Long-term archive", "TB in archive storage", 500, 50],
  ["private-app", "Apps", "App Service", "App Service workers", 3, 1],
  ["landing-zone", "Infrastructure", "Server protection", "Protected servers", 20, 5],
  ["ai-docs", "AI", "Document Intelligence", "Thousand pages read, with 20% extracted", 500, 50],
  ["iot-streaming", "Data", "Stream Analytics", "Streaming units", 6, 1],
  ["web-postgres", "Apps", "App VMs + disks", "App servers with disks", 2, 1],
  ["windows-migration", "Infrastructure", "Business app", "Application servers", 6, 1],
  ["ai-copilot", "AI", "App Service", "Assistant app workers", 2, 1],
  ["data-platform", "Data", "Analytics lake", "TB in the analytics lake", 5, 1],
  ["aks-prod", "Apps", "User pool", "AKS application nodes", 4, 1],
  ["dev-test", "Infrastructure", "Developer VMs", "Development VMs", 10, 2],
  ["ai-gpu-aks", "AI", "AKS inference pool", "GPU nodes", 2, 1],
  ["sql-ag", "Data", "SQL backups", "TB of database backups", 2, 1],
  ["serverless-api", "Apps", "Log Analytics", "GB of logs per month", 50, 10],
  ["canada-dr", "Infrastructure", "East standby app", "Warm standby servers", 2, 1],
  ["ai-vision", "AI", "AKS preprocessing", "Preprocessing nodes", 4, 1],
  ["ecommerce", "Apps", "SQL orders", "Order databases", 1, 1],
];

export const costModels = definitions.map(([id, category, component, unit, initial, step]) => {
  const design = designBudget(id);
  const components = design.nodes.map(([name, , , , values]) => ({
    name, cents: values.reduce((sum, value) => sum + Math.round(value * 100), 0),
  }));
  const driver = components.findIndex((item) => item.name === component);
  if (driver < 0) throw new Error("Missing cost driver for " + id);
  return { id, category, title: design.title, driver, unit, initial, step, components, purpose: design.purpose };
});

export function LandingCostModels() {
  return (
    <section id="cost-models" aria-labelledby="cost-models-heading">
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "ItemList", "@id": SITE_URL + "/#cost-models",
        name: "Azure cost models", numberOfItems: costModels.length,
        itemListElement: costModels.map((model, index) => ({
          "@type": "ListItem", position: index + 1, name: model.title, url: SITE_URL + "/architectures/" + model.id,
        })),
      }} />
      <ModelExplorer models={costModels} />
    </section>
  );
}
