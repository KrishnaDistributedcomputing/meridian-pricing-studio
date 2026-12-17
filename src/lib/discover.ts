import { REGIONS } from "./azure/regions";
import { matchSpecs } from "./vm/specs";

export type DiscoverVm = { sku: string; label: string; detail: string };
export type DiscoverService = { id: string; label: string; detail: string };
export type DiscoverRegion = { id: string; label: string; detail: string };

const SERVICES: { id: string; label: string; detail: string; aliases: string[] }[] = [
  { id: "vm", label: "Virtual Machines", detail: "Sizes, reservations, savings plans, and Hybrid Benefit.", aliases: ["vm", "virtual machine", "virtual machines"] },
  { id: "aks", label: "Azure Kubernetes Service", detail: "Cluster tier, node pools, and OS disks.", aliases: ["aks", "kubernetes"] },
  { id: "disks", label: "Managed Disks", detail: "Premium SSD, Standard SSD, HDD, and Ultra.", aliases: ["disk", "disks", "managed disk", "premium ssd"] },
  { id: "redis", label: "Azure Managed Redis", detail: "Balanced, memory, and compute cache tiers.", aliases: ["redis", "cache"] },
  { id: "cassandra", label: "Managed Instance for Apache Cassandra", detail: "Node size, count, and data disks.", aliases: ["cassandra"] },
  { id: "sql", label: "Azure SQL Database", detail: "General Purpose vCore compute.", aliases: ["sql", "sql database"] },
  { id: "storage", label: "Blob storage", detail: "Hot, Cool, Cold, and Archive capacity.", aliases: ["storage", "blob"] },
  { id: "bandwidth", label: "Bandwidth", detail: "Internet egress and inter-region transfer.", aliases: ["bandwidth", "egress", "data transfer"] },
  { id: "openai", label: "Azure OpenAI", detail: "Token meters from the Retail Prices API.", aliases: ["openai", "gpt"] },
  { id: "logs", label: "Log Analytics", detail: "Data ingestion for Azure Monitor.", aliases: ["log analytics", "monitor"] },
];

export function discover(query: string): { vms: DiscoverVm[]; services: DiscoverService[]; regions: DiscoverRegion[] } {
  const raw = query.trim().toLowerCase();
  const compact = raw.replace(/[^a-z0-9]/g, "");
  if (compact.length < 2) return { vms: [], services: [], regions: [] };
  return {
    vms: matchSpecs(query, 6).map((spec) => ({
      sku: spec.sku,
      label: spec.sku.replace(/^Standard_/, "").replace(/_/g, " "),
      detail: `${spec.vcpus} vCPU · ${spec.memoryGiB} GiB · ${spec.computeNote}`,
    })),
    services: SERVICES.filter((service) =>
      [service.label, service.id, ...service.aliases].some((value) => value.toLowerCase().replace(/[^a-z0-9]/g, "").includes(compact) || value.toLowerCase().includes(raw)),
    )
      .slice(0, 4)
      .map(({ id, label, detail }) => ({ id, label, detail })),
    regions: REGIONS.filter((region) => region.name.toLowerCase().includes(raw) || region.id.includes(compact))
      .slice(0, 4)
      .map((region) => ({ id: region.id, label: region.name, detail: region.geography })),
  };
}
