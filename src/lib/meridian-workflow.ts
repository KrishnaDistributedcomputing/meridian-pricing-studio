import { CATALOG_ENTRY, catalogSelection } from "./catalog-links";

export const azureCalculator = "https://azure.microsoft.com/en-us/pricing/calculator/";

// Reuse this ordered explanation for the interactive graphic and the text-only page.
export const workflow = [
  {
    id: "workload", name: "Workload", title: "Describe the workload",
    input: "Users, usage, regions and recovery goals",
    detail: "Start with a reference architecture, pick services in the calculator or describe a workload to Ask Meridian. Check the quantities and defaults before accepting them.",
    output: "A set of sizing assumptions",
    action: "Edit this example",
  },
  {
    id: "design", name: "Architecture", title: "Trace the design",
    input: "Sizing assumptions and service choices",
    detail: "Follow the traffic arrows from entry to storage. Check identity, network boundaries, logging and recovery. Map each component to a billable item or explain why it is included.",
    output: "A component diagram and bill of materials",
    action: "Explore this architecture",
  },
  {
    id: "rates", name: "Azure rates", title: "Match each service to a meter",
    input: "Service, SKU, region, currency and unit",
    detail: "Meridian checks published rates from Microsoft’s Azure Retail Prices API. Match the unit to the workload, such as hours or gigabytes. Check the rate date and investigate missing meters.",
    output: "A regional rate or a flagged gap for each item",
    action: "Look up Azure rates",
  },
  {
    id: "estimate", name: "Draft estimate", title: "Check the cost breakdown",
    input: "Meter rates, usage and pricing tiers",
    detail: "Meridian generates a planning estimate. Resolve missing prices and review the SKU checklist. Next, use the services and quantities to build the customer costing sheet in Azure Pricing Calculator.",
    output: "A draft with SKUs, quantities and exclusions",
    action: "Open this public example",
  },
  {
    id: "calculator", name: "Costing sheet", title: "Build the costing sheet",
    input: "The draft’s SKU checklist and customer terms",
    detail: "In Azure Pricing Calculator, add each service manually. Match the SKU, region, quantity and usage. Set the currency and applicable licensing program. Check monthly and upfront costs, then select Export to download Excel.",
    output: "The customer costing sheet in Excel (.xlsx)",
    action: "Open Azure Pricing Calculator",
  },
  {
    id: "baseline", name: "Upload Excel", title: "Save the customer estimate",
    input: "The reviewed Excel export",
    detail: "In Calculator estimates, select Upload calculator export. Choose the Excel file, review the totals and select Save costing sheet. For a price update, export a fresh workbook and compare it under Upload new version.",
    output: "A saved snapshot and version history",
    action: "Open Calculator estimates",
  },
  {
    id: "plan", name: "Deployment plan", title: "Review the proposed rollout",
    input: "The design and its costing assumptions",
    detail: "Optionally, use Ask Meridian or a connected agent to draft the rollout. Assign owners, check capacity and agree on tests and rollback. Deployment requires a separate human decision.",
    output: "A runbook and readiness checks",
    action: "Review in Ask Meridian",
  },
] as const;

export type StepId = (typeof workflow)[number]["id"];
export type ScenarioId = "expressroute" | "avd" | "serverless-api";
type Scenario = {
  id: ScenarioId; label: string; location: string;
  // Short label on the diagram and an example to inspect in the detail panel.
  notes: Record<StepId, [string, string]>;
};
export const scenarios: Scenario[] = [
  {
    id: "expressroute", label: "ExpressRoute", location: "East US · USD",
    notes: {
      workload: ["2 circuits", "Plan two circuits in East US. The recovery targets are 120 minutes to restore service and 15 minutes of data loss."],
      design: ["Diverse paths", "Trace the on-premises routers through independent peering locations to the shared Azure gateway. Check for a shared failure point."],
      rates: ["East US · USD", "Review circuit bandwidth, gateway hours and outbound traffic separately. Request a quote from each connectivity provider."],
      estimate: ["Carrier fees open", "The Azure subtotal excludes missing carrier charges. A second circuit does not automatically fund a second region."],
      calculator: ["Circuit + gateway", "Add both ExpressRoute circuits and the East US gateway. Match bandwidth and data plan. Record carrier fees separately."],
      baseline: ["Excel versions", "Compare a two-circuit export with the previous design. Explain any change in gateway, bandwidth or upfront costs."],
      plan: ["Failover drill", "Withdraw the primary route in a controlled test. Verify the secondary path in both directions, then restore and retest the preferred route."],
    },
  },
  {
    id: "avd", label: "Virtual Desktop", location: "Canada Central · CAD",
    notes: {
      workload: ["20 hosts", "Start with 20 session hosts and 2,000 GB of profile storage. Check the number of simultaneous users and the business-hours schedule."],
      design: ["Hosts + profiles", "Trace Entra sign-in, the gateway and broker, session hosts and the FSLogix profile share. Check isolation between user groups."],
      rates: ["Canada Central · CAD", "Check Canadian-dollar compute rates, disk units and profile storage charges for Canada Central. Verify licence eligibility separately."],
      estimate: ["Host hours", "Compare 20 hosts with a smaller pool. Reducing running hours changes compute charges while persistent disks and profiles still incur costs."],
      calculator: ["VMs + storage", "Enter 20 hosts in Canada Central, their running hours, disks and 2,000 GB of profile storage. Check user licences and price in CAD."],
      baseline: ["Pool comparison", "Compare the new pool with the earlier export. Separate changes in host hours from changes in profile capacity."],
      plan: ["Sign-in test", "Pilot one host pool. Test sign-in, profile attachment and recovery after a host is drained. Keep a rollback path to the original pool."],
    },
  },
  {
    id: "serverless-api", label: "Serverless API", location: "East US · USD",
    notes: {
      workload: ["5M calls/month", "Start with five million monthly requests. Verify peak calls per second, execution time, memory and events per request."],
      design: ["API → functions", "Trace requests through API Management to Azure Functions. Check event routing, storage access, secrets and telemetry."],
      rates: ["East US · USD", "Check the billing unit for requests, function execution, events and log ingestion. Confirm which free grants apply."],
      estimate: ["Usage tiers", "Compare five million calls with a higher volume. Look for changes in execution, throughput units, storage and log charges."],
      calculator: ["Calls + events", "Use five million calls per month. Match function execution time and memory, Event Hubs throughput, Cosmos DB capacity, storage and logs."],
      baseline: ["Volume changes", "Compare exports for the two traffic levels and identify which services account for the difference."],
      plan: ["Load test", "Deploy a test revision, replay a burst of requests, inspect failures and queue depth, then rehearse routing back to the previous revision."],
    },
  },
];

const rateExamples: Record<ScenarioId, [string, string, string]> = {
  expressroute: ["ExpressRoute", "eastus", "USD"],
  avd: ["Virtual Machines", "canadacentral", "CAD"],
  "serverless-api": ["Functions", "eastus", "USD"],
};

export function serviceRates(id: ScenarioId, service: string) {
  const [, region, currency] = rateExamples[id];
  return catalogSelection(CATALOG_ENTRY, "", service, region, currency);
}

export function workflowTarget(step: StepId, id: ScenarioId) {
  switch (step) {
    case "design": return "/architectures/" + id;
    case "rates": return serviceRates(id, rateExamples[id][0]);
    case "estimate": return "/agents?example=" + id + "#examples";
    case "calculator": return azureCalculator;
    case "baseline": return "/estimates";
    default: return "/assistant?example=" + id;
  }
}
