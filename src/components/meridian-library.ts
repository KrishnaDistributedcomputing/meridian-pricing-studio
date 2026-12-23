import { publicDesign } from "@/lib/architecture/public-design";
import { flowProfiles } from "@/lib/architecture/flow-profile";
import { runbook } from "@/lib/architecture/runbooks";
import { regionLabel } from "@/lib/azure/regions";
import { catalogSelection, CATALOG_ENTRY } from "@/lib/catalog-links";
import { costModels } from "@/lib/cost-models/catalog";
import type { CostModel } from "@/lib/cost-models/types";
import { scenarios, type ScenarioId, type StepId } from "@/lib/meridian-workflow";
import { layoutRoute } from "./meridian-layout";
import { topologies, type ServiceInfo, type Topology } from "./meridian-topologies";

export type Walkthrough = {
  id: string;
  title: string;
  label: string;
  location: string;
  featured?: ScenarioId;
  graph: Topology;
  notes: Record<StepId, [string, string]>;
};

type Design = ReturnType<typeof publicDesign>["design"];
const catalogNames: Record<string, string> = {
  "Managed Disks": "Storage", "Blob Storage": "Storage", "Azure Managed Redis": "Redis Cache",
};

function icon(service: string, label: string): ServiceInfo["kind"] {
  if (/GPU|inference|H100|A100/i.test(label)) return "gpu";
  if (/private endpoint|blob endpoint/i.test(label)) return "private";
  if (/firewall|web firewall/i.test(label)) return "firewall";
  if (/Redis/i.test(label)) return "redis";
  if (/Entra|domain controllers/i.test(label)) return "entra";
  if (/disks?$/i.test(label) && service === "Managed Disks") return "disk";
  switch (service) {
    case "Azure Cosmos DB": return "cosmos";
    case "Azure Cognitive Search": return "search";
    case "Foundry Models": case "Foundry Tools": return "ai";
    case "SQL Database": case "Azure Database for PostgreSQL": case "Azure Synapse Analytics":
    case "Azure Managed Instance for Apache Cassandra": return "sql";
    case "Azure Kubernetes Service": return "kubernetes";
    case "Azure Managed Redis": return "redis";
    case "API Management": return "api";
    case "Functions": return "functions";
    case "Virtual Machines": return "hosts";
    case "Managed Disks": return "disk";
    case "Storage": case "Blob Storage": return "blob";
    case "Azure Monitor": case "Log Analytics": return "logs";
    case "Event Hubs": case "Event Grid": case "IoT Hub": return "events";
    case "Azure Data Factory v2": case "Stream Analytics": return "pipeline";
    case "Service Bus": return "queue";
    case "Azure Firewall": case "Azure DDOS Protection": case "Microsoft Defender for Cloud": return "firewall";
    case "Key Vault": case "Azure Bastion": return "vault";
    case "Application Gateway": case "VPN Gateway": case "NAT Gateway": return "gateway";
    case "Load Balancer": return "balance";
    case "Azure DNS": case "Virtual Network": case "Bandwidth": return "vnet";
    default: return "app";
  }
}

// Component names are for display. Catalog queries take service names and ARM region IDs.
function priceAction(model: CostModel, lines: Design["lines"]) {
  const line = lines[0];
  const site = model.meterSites[line.role];
  const service = catalogNames[line.service] ?? line.service;
  const region = site === "global" ? "global" : site === "secondary" ? model.secondaryRegion : model.region;
  if (!region || site === "zone" || lines.some(l => l.service !== line.service || model.meterSites[l.role] !== site)) {
    return { href: "/architectures/" + model.id + "#costs", text: "Review component charges" };
  }
  return { href: catalogSelection(CATALOG_ENTRY, "", service, region, "USD"), text: "View " + service + " rates" };
}

function serviceId(index: number) { return "component-" + index; }
const colors = ["#72dcff", "#6cebd3", "#c3a7ff", "#ffca75", "#88baff"];
const format = (n: number) => n.toLocaleString("en-US");

// Build just the walkthrough view on the server. Never expose the static
// example budget as a current price or load all 55 quotes on page open.
export function walkthrough(model: CostModel): Walkthrough {
  const { id, title, inputs, region, secondaryRegion } = model;
  const known = scenarios.find(s => s.id === id);
  if (known) return { ...known, title, featured: known.id, graph: topologies[known.id] };

  const { design, route } = publicDesign(model);
  const book = runbook(id);
  const { payloads } = flowProfiles[id];
  const location = regionLabel(region) + (secondaryRegion ? " + " + regionLabel(secondaryRegion) : "") + " · USD";
  const sizing = inputs.map(i => i.label + " " + format(i.initial)).join(" · ");
  const change = book.scenario;
  const input = inputs[change.index];
  const delta = input.label + " " + format(input.initial) + " → " + format(change.value);
  const nodes: ServiceInfo[] = [{
    id: "source", kind: "client", label: route.source, caption: "Start here",
    role: model.purpose, cost: sizing, action: { href: "/architectures/" + id + "#assumptions", text: "Review sizing assumptions" },
  }];

  function component(index: number): ServiceInfo {
    const label = design.nodes[index][0];
    const lines = design.lines.filter(l => l.node === index);
    const first = lines[0];
    const step = route.steps.find(s => s.node === index);
    return {
      id: serviceId(index), label, kind: icon(first.service, label),
      caption: step?.boundary ?? first.group,
      role: step?.action ?? [first.service, first.region, first.pillar].join(" · "),
      cost: lines.slice(0, 2).map(l => l.basis).join(" • ") +
        (lines.length > 2 ? " • " + (lines.length - 2) + " more charges in the breakdown" : ""),
      action: priceAction(model, lines),
    };
  }

  const connections = route.steps.map((step, n) => {
    const target = component(step.node);
    nodes.push(target);
    // The billing tree does not define traffic. A follow-up call may come
    // from the original client or a previous service (including node 0).
    const caller = step.via ?? (n ? route.steps[n - 1].node : "source");
    return {
      from: caller === "source" ? "source" : serviceId(caller), to: target.id, color: colors[n % colors.length],
      role: [payloads[step.node], step.action].join(" — "), cost: target.cost,
    };
  });
  const supporting = design.nodes.flatMap((_, i) => route.steps.some(s => s.node === i) ? [] : [component(i)]);
  const graph: Topology = {
    ...layoutRoute(nodes, connections), supporting,
    summary: model.purpose,
  };
  const meters = design.lines.length + " charges";
  const checks = [...new Set(design.lines.map(line => line.component))].join(", ");
  const notes: Walkthrough["notes"] = {
    workload: [regionLabel(region), sizing],
    design: [route.source, "Start at " + route.source + ". " + route.steps[0].action + " " + route.steps.at(-1)!.action],
    rates: [meters, design.lever],
    estimate: [change.name, delta + ". " + change.rationale],
    calculator: ["SKU checklist", "Match the " + meters + " for " + checks + ". " + sizing],
    baseline: ["Compare exports", "Compare two Excel exports using this change. " + delta + ". Check monthly and upfront differences separately."],
    plan: [design.owner, book.availability[1] + " " + book.availability[2]],
  };
  return { id, label: title, title, location, graph, notes };
}

export const walkthroughs = costModels.map(walkthrough);
