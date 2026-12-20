import { regionLabel } from "../azure/regions";
import { templateDrafts, templateList } from "../templates";
import { AREAS, PILLARS, type Design } from "./types";
import { platform } from "./platform";
import { ai } from "./ai";
import { workloads } from "./workloads";
import { patterns } from "./patterns";
import { currentRole } from "./roles";

const designs = new Map(Object.entries({ ...patterns, ...platform, ...workloads, ...ai }));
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
  switch (d.meterName) {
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
