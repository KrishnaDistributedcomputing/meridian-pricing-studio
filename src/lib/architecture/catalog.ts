import { byWorkload } from "./expansion";
import { regionLabel } from "../azure/regions";
import { templateDrafts, templateList } from "../templates";
import { AREAS, PILLARS, type Design } from "./types";
import { platform } from "./platform";
import { ai } from "./ai";
import { workloads } from "./workloads";
import { patterns } from "./patterns";
import { currentRole } from "./roles";

const designs = new Map(Object.entries({ ...patterns, ...platform, ...workloads, ...ai, ...byWorkload(item => item.design) }));
export const designFor = (id: string): Design | undefined => designs.get(id);
export const catalog = templateList()
  .filter(item => designs.has(item.id))
  .map(item => ({ ...item, design: designs.get(item.id)! }))
  .sort((a, b) => a.design.title.localeCompare(b.design.title, "en"));

export function componentFor(id: string, role?: string) {
  const resolved = currentRole(id, role ?? "");
  const entry = designFor(id)?.nodes.find(node => node[3].includes(resolved));
  return entry && { component: entry[0], pillar: PILLARS[entry[5]], area: AREAS[entry[6]] };
}

const services: Record<string, string> = {
  vm: "Virtual Machines", aks: "Azure Kubernetes Service", disk: "Managed Disks",
  redis: "Azure Managed Redis", cassandra: "Azure Managed Instance for Apache Cassandra",
  storage: "Blob Storage", bandwidth: "Bandwidth",
};
type Draft = Record<string, unknown>;
const number = (value: unknown) => Number(value).toLocaleString("en-US");
function basis(d: Draft) {
  const capacity = d.sku ? [d.nodes ?? d.quantity, "×", d.sku, d.os, d.hoursPerMonth && d.hoursPerMonth + " h", d.model].filter(Boolean).join(" ") : "";
  const disks = Array.isArray(d.disks) ? d.disks.map(item => [item.count, "×", item.size, item.series].join(" ")) : [];
  if (d.quantity === 0 && d.notes) return String(d.notes);
  if (d.includeBaseCompute) return d.skuEquals + " · base compute plus zone redundancy · " + d.hoursPerMonth + " h";
  if (d.productName === "Files v2") return "Azure Files · " + d.skuEquals + " · " + number(d.usage) + " GB";
  // Spell out retail meter blocks on the public architecture and workbook.
  if (d.serviceName === "Azure DNS") return d.meterName === "Private Queries"
    ? number(d.usage) + " million private queries" : d.meterName + " · " + number(d.quantity) + " × 1 month";
  switch (d.meterName) {
    case "Azure Managed VNET Orchestration Activity Run": return number(Number(d.usage) * 1000) + " activity runs";
    case "Azure Managed VNET Data Movement": return number(d.hoursPerMonth) + " DIU-hours";
    case "Standard Data Processed": if (d.serviceName === "Azure Synapse Analytics") return number(d.usage) + " TB scanned"; break;
    case "Standard Data Processed - Ingress":
    case "Standard Data Processed - Egress": return d.meterName + " · " + number(d.usage) + " GB";
    case "Standard Private Endpoint": return number(d.quantity) + " private endpoint(s) × " + number(d.hoursPerMonth) + " h";
    case "Standard Registry Unit":
    case "S2 DTUs": return d.meterName + " · " + number(d.quantity) + " × " + number(d.hoursPerMonth) + " h ÷ 24";
    case "Standard vCPU Active Usage": return number(d.usage) + " billable vCPU-seconds";
    case "Standard Memory Active Usage": return number(d.usage) + " billable GiB-seconds";
    case "Standard Requests": return number(d.usage) + " million billable requests";
    case "Basic Messaging Operations": return number(d.usage) + " million messaging operations";
    case "SSH File Transfer Protocol LRS Hour Enabled": return number(d.usage) + " SFTP enabled hours";
    case "Standard Operations": if (d.serviceName === "Event Grid") return number(Number(d.usage) * 100_000) + " operations"; break;
    case "Standard Metered Data 1 Gbps Circuit": return number(d.quantity) + " × 1 Gbps circuit · 1 month";
    case "Metered Data - Data Transfer Out": return number(d.usage) + " GB outbound across all circuits";
    case "On Demand Execution Time": return number(d.usage) + " GB-seconds";
    case "On Demand Total Executions": return number(Number(d.usage) * 10) + " invocations";
    case "Hot Write Operations":
    case "Hot Read Operations": return number(Number(d.usage) * 10_000) + " storage operations";
    case "General Purpose Data Stored": return number(d.quantity) + " × " + number(d.usage) + " GB provisioned";
    case "Hot LRS Data Stored": return number(d.usage) + " GB stored";
    case "Consumption Calls": return number(Number(d.usage) * 10_000) + " API calls";
    case "Standard Execution Time": return number(d.usage) + " GB-seconds";
    case "Standard Total Executions": return number(Number(d.usage) * 10) + " invocations";
    case "Standard Throughput Unit": return number(d.quantity) + " TU × " + number(d.hoursPerMonth) + " h";
    case "Standard Ingress Events": return number(Number(d.usage) * 1_000_000) + " events";
    case "100 RU/s": return number(Number(d.quantity) * 100) + " RU/s × " + number(d.hoursPerMonth) + " h";
    case "Data Stored": return number(d.usage) + " GB stored";
    case "Analytics Logs Data Ingestion": return number(d.usage) + " GB ingested";
  }
  switch (d.kind) {
    case "vm": return [capacity, ...disks].join(" · ");
    case "aks": return [capacity, String(d.tier), d.includeClusterFee && d.tier !== "free" && "cluster fee"].filter(Boolean).join(" · ");
    case "disk": return [d.count, "×", d.size, d.series, d.redundancy].join(" ");
    case "redis": return [capacity, d.ha && "HA"].filter(Boolean).join(" · ");
    case "cassandra": return capacity;
    case "storage": return [number(d.gb), "GB", d.access, d.redundancy].join(" ");
    case "bandwidth": return [number(d.gb), "GB", d.mode === "internet" ? "internet via Microsoft network" : d.mode, d.destination].filter(Boolean).join(" ");
    default: return [
      d.meterName || d.meterIncludes || d.productIncludes, d.skuEquals,
      Number(d.usage) > 1 ? number(d.usage) + " meter units" : (d.quantity || 1) + " × " + (d.hoursPerMonth || 730) + " h if hourly",
    ].filter(Boolean).join(" · ");
  }
}

export function designBudget(id: string) {
  const entry = designFor(id);
  const template = templateDrafts(id, "");
  if (!entry || !template) throw new Error("Unknown architecture.");
  const drafts = new Map(template.drafts.map(d => [String(d.role), d]));
  const lines = entry.nodes.flatMap(([label, , , roles, amounts, pillar, area], node) =>
    roles.map((role, i) => {
      const draft = drafts.get(role);
      if (!draft) throw new Error("Check the costing role " + role + " in " + id);
      return {
        role, node, component: label, group: String(draft.group), monthly: amounts[i],
        service: String(draft.serviceName || services[String(draft.kind)] || draft.kind),
        region: regionLabel(String(draft.region)), basis: basis(draft),
        pillar: PILLARS[pillar], area: AREAS[area],
      };
    }));
  return { ...entry, id, category: template.info.category, costCenter: "AZ-" + id.toUpperCase(), lines };
}
