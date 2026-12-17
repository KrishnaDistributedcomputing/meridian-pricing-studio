import type { WorkDraft } from "./azure/resolve";

export type TemplateInfo = {
  id: string;
  name: string;
  summary: string;
  lines: number;
  region: string;
};

const TEMPLATES: Record<string, { info: TemplateInfo; drafts: (region: string) => WorkDraft[] }> = {
  "enterprise-bom": {
    info: {
      id: "enterprise-bom",
      name: "Enterprise Production Workload — DataDisk — 3 Years RI",
      summary: "A full production BOM: VM groups, four AKS pools, managed disks, Cassandra, and Redis.",
      lines: 27,
      region: "canadacentral",
    },
    drafts: (region) => enterprise(region),
  },
  "three-tier": {
    info: {
      id: "three-tier",
      name: "Enterprise 3-tier web + SQL HA",
      summary: "Web tier, application tier, zone-redundant SQL, Premium disks, and a WAF gateway.",
      lines: 6,
      region: "canadacentral",
    },
    drafts: (region) => [
      vm(region, "Web tier", "Web", "Standard_D2s_v5", 2, "payg", []),
      vm(region, "Application tier", "App", "Standard_D4s_v5", 2, "sp-1", [{ series: "premium", size: "P20", redundancy: "LRS", count: 2 }]),
      { kind: "meter", role: "SQL Database HA", group: "Data", region, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: "4 vCore Zone Redundancy", serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1 },
      disk(region, "Data disks", "Data", "premium", "P30", 2),
      meter(region, "Application Gateway WAF", "Edge", "Application Gateway", "", "WAF v2", "Networking", "WAF"),
      meter(region, "Standard public IP", "Edge", "Virtual Network", "IP Addresses", "Standard IPv4 Static Public IP", "Networking"),
    ],
  },
  aks: {
    info: {
      id: "aks",
      name: "AKS microservices platform",
      summary: "Standard AKS with system, application, and data node pools plus a load balancer.",
      lines: 4,
      region: "canadacentral",
    },
    drafts: (region) => [
      aks(region, "AKS: System pool", "Platform", "Standard_D4s_v5", 3, "standard"),
      aks(region, "AKS: Shared application workers", "Platform", "Standard_D8s_v5", 6, "standard", false),
      aks(region, "AKS: Elasticsearch data", "Data", "Standard_E8s_v5", 3, "standard", false),
      meter(region, "Standard load balancer", "Edge", "Load Balancer", "", "Standard", "Networking"),
    ],
  },
  ai: {
    info: {
      id: "ai",
      name: "Enterprise AI / RAG stack",
      summary: "GPT-4o token estimate, a small app tier, and hot storage. OpenAI meters often price in East US.",
      lines: 4,
      region: "eastus",
    },
    drafts: (region) => [
      { kind: "meter", role: "GPT-4o input tokens", group: "AI", region, serviceName: "Azure OpenAI", meterIncludes: "gpt-4o", skuIncludes: "Inp", usage: 5000, quantity: 1, hoursPerMonth: 730, serviceFamily: "AI + Machine Learning" },
      { kind: "meter", role: "GPT-4o output tokens", group: "AI", region, serviceName: "Azure OpenAI", meterIncludes: "gpt-4o", skuIncludes: "Outp", usage: 1500, quantity: 1, hoursPerMonth: 730, serviceFamily: "AI + Machine Learning" },
      vm(region, "RAG application", "App", "Standard_D4s_v5", 2, "payg", []),
      { kind: "storage", role: "Document corpus", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 500 },
    ],
  },
  "canada-dr": {
    info: {
      id: "canada-dr",
      name: "Canada multi-region active-passive DR",
      summary: "Canada Central primary and a smaller Canada East passive copy, with inter-region transfer.",
      lines: 5,
      region: "canadacentral",
    },
    drafts: () => [
      { ...vm("canadacentral", "Primary app", "Primary", "Standard_D8s_v5", 2, "ri-1", [{ series: "premium", size: "P30", redundancy: "LRS", count: 2 }]), lockRegion: true },
      { ...vm("canadaeast", "Passive app", "Passive", "Standard_D4s_v5", 2, "payg", []), lockRegion: true },
      { kind: "meter", role: "Primary SQL", group: "Primary", region: "canadacentral", lockRegion: true, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: "4 vCore", serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1 },
      { kind: "meter", role: "Passive SQL", group: "Passive", region: "canadaeast", lockRegion: true, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: "2 vCore", serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1 },
      { kind: "bandwidth", role: "Inter-region replication", group: "Network", region: "canadacentral", mode: "inter-region", gb: 500, destination: "Canada East", lockRegion: true },
    ],
  },
  avd: {
    info: {
      id: "avd",
      name: "AVD 100-user virtual desktop",
      summary: "Twenty Windows session hosts with Hybrid Benefit, sized for about five users each, plus profile storage.",
      lines: 4,
      region: "canadacentral",
    },
    drafts: (region) => [
      vm(region, "AVD session hosts", "Desktop", "Standard_D4s_v5", 20, "ri-1", [], "windows-ahb"),
      { kind: "storage", role: "FSLogix profiles", group: "Desktop", region, access: "Hot", redundancy: "ZRS", gb: 2000 },
      meter(region, "Azure Bastion", "Access", "Azure Bastion", "", "Standard Gateway", "Networking"),
      meter(region, "Log Analytics", "Operations", "Log Analytics", "", "Analytics Logs Data Ingestion", "Management and Governance", "", 600),
    ],
  },
  "web-postgres": {
    info: {
      id: "web-postgres",
      name: "Enterprise web app + PostgreSQL",
      summary: "Canada Central D4s v5, Premium SSD v2, PostgreSQL Flexible Server, a load balancer, and egress.",
      lines: 4,
      region: "canadacentral",
    },
    drafts: (region) => [
      vm(region, "App tier", "App", "Standard_D4s_v5", 2, "payg", [{ series: "premium-v2", size: "256", redundancy: "LRS", count: 2 }]),
      { kind: "meter", role: "PostgreSQL Flexible Server", group: "Data", region, serviceName: "Azure Database for PostgreSQL", productName: "Azure Database for PostgreSQL Flexible Server General Purpose Ddsv5 Series Compute", skuEquals: "vCore", serviceFamily: "Databases", hoursPerMonth: 730, quantity: 4 },
      { kind: "meter", role: "Standard load balancer", group: "Edge", region: "Global", serviceName: "Load Balancer", skuEquals: "Standard", meterName: "Standard Included LB Rules and Outbound Rules", serviceFamily: "Networking", hoursPerMonth: 730, quantity: 1 },
      { kind: "bandwidth", role: "Internet egress", group: "Network", region, mode: "internet", gb: 500 },
    ],
  },
  "aks-prod": {
    info: {
      id: "aks-prod",
      name: "Production AKS microservices",
      summary: "System and user pools, Managed Redis, Premium SSD volumes, and egress.",
      lines: 5,
      region: "canadacentral",
    },
    drafts: (region) => [
      { kind: "aks", role: "AKS system pool", group: "Platform", region, sku: "Standard_D4s_v5", nodes: 3, clusters: 1, tier: "standard", includeClusterFee: true, os: "linux", model: "payg", riBilling: "monthly", hoursPerMonth: 730, osDisk: { series: "premium", size: "P20", redundancy: "LRS" } },
      { kind: "aks", role: "AKS user pool", group: "Platform", region, sku: "Standard_D8s_v5", nodes: 4, clusters: 1, tier: "standard", includeClusterFee: false, os: "linux", model: "payg", riBilling: "monthly", hoursPerMonth: 730, osDisk: { series: "premium", size: "P20", redundancy: "LRS" } },
      { kind: "redis", role: "Managed Redis B10", group: "Cache", region, tier: "Balanced", sku: "B10", quantity: 1, ha: true, model: "payg", hoursPerMonth: 730 },
      { kind: "disk", role: "Premium SSD persistent volumes", group: "Storage", region, series: "premium", size: "P30", redundancy: "LRS", count: 4, quantity: 4 },
      { kind: "bandwidth", role: "Internet egress", group: "Network", region, mode: "internet", gb: 1000 },
    ],
  },
  "ai-rag": {
    info: {
      id: "ai-rag",
      name: "Enterprise AI / RAG workload",
      summary: "D4s v5 orchestration, an NC4as T4 v3 GPU, storage, a private endpoint, and egress.",
      lines: 5,
      region: "canadacentral",
    },
    drafts: () => [
      { ...vm("canadacentral", "Orchestration", "App", "Standard_D4s_v5", 2, "payg", []), lockRegion: true },
      { ...vm("eastus", "GPU inference", "AI", "Standard_NC4as_T4_v3", 1, "payg", []), lockRegion: true },
      { kind: "storage", role: "Document corpus", group: "Data", region: "canadacentral", access: "Hot", redundancy: "LRS", gb: 2000, lockRegion: true },
      { kind: "meter", role: "Private endpoint", group: "Network", region: "canadacentral", lockRegion: true, serviceName: "Virtual Network", productIncludes: "Private Link", meterIncludes: "Private Endpoint", serviceFamily: "Networking", hoursPerMonth: 730, quantity: 2 },
      { kind: "bandwidth", role: "Internet egress", group: "Network", region: "canadacentral", mode: "internet", gb: 200, lockRegion: true },
    ],
  },
  "data-platform": {
    info: {
      id: "data-platform",
      name: "Data and analytics platform",
      summary: "Managed Cassandra on E8s v5, Premium disks, hot storage, and cross-region backup transfer.",
      lines: 4,
      region: "canadacentral",
    },
    drafts: (region) => [
      { kind: "cassandra", role: "Cassandra E8s v5 workers", group: "Data", region, sku: "Apache_Cassandra_Standard_E8s_v5", quantity: 3, hoursPerMonth: 730, disksPerNode: 0, diskGb: 0 },
      { kind: "disk", role: "Premium data disks", group: "Data", region, series: "premium", size: "P30", redundancy: "LRS", count: 6, quantity: 6 },
      { kind: "storage", role: "Analytics lake", group: "Data", region, access: "Hot", redundancy: "LRS", gb: 5000 },
      { kind: "bandwidth", role: "Cross-region backup", group: "Network", region, mode: "inter-region", gb: 1000, destination: "Canada East" },
    ],
  },
};

export function templateList(): TemplateInfo[] {
  return Object.values(TEMPLATES).map((template) => template.info);
}

export function templateDrafts(id: string, region: string): { info: TemplateInfo; drafts: WorkDraft[] } | null {
  const template = TEMPLATES[id];
  if (!template) return null;
  return { info: template.info, drafts: template.drafts(region || template.info.region) };
}

function enterprise(region: string): WorkDraft[] {
  const disks: WorkDraft[] = [
    ["P10", "premium", 4],
    ["P20", "premium", 8],
    ["P50", "premium", 2],
    ["E1", "standard-ssd", 10],
    ["E4", "standard-ssd", 6],
    ["E6", "standard-ssd", 4],
    ["E10", "standard-ssd", 6],
    ["E15", "standard-ssd", 4],
    ["E20", "standard-ssd", 4],
    ["E40", "standard-ssd", 2],
    ["S15", "standard-hdd", 4],
  ].map(([size, series, count]) => disk(region, `Managed disks ${size}`, "Storage", series as "premium", size as string, count as number));
  return [
    vm(region, "Virtual Machines: GMB / AMQ (VM) - 3 VM", "Messaging", "Standard_E2s_v5", 3, "ri-3", [{ series: "standard-ssd", size: "E10", redundancy: "LRS", count: 3 }], "linux", {
      mode: "inter-region",
      gb: 5,
      destination: "East Asia",
    }),
    vm(region, "Virtual Machines: API tier", "App", "Standard_D4s_v5", 4, "ri-3", [{ series: "premium", size: "P20", redundancy: "LRS", count: 4 }]),
    vm(region, "Virtual Machines: background workers", "App", "Standard_D8s_v5", 6, "ri-3", []),
    vm(region, "Virtual Machines: Windows admin", "Ops", "Standard_E4s_v5", 2, "ri-1", [], "windows-ahb"),
    aks(region, "AKS: System pool", "Kubernetes", "Standard_D4s_v5", 3, "standard"),
    aks(region, "AKS: Shared application workers", "Kubernetes", "Standard_D8s_v5", 8, "standard", false),
    aks(region, "AKS: Elasticsearch data workers", "Kubernetes", "Standard_E8s_v5", 6, "standard", false, "E20"),
    aks(region, "AKS: Elasticsearch master", "Kubernetes", "Standard_E2s_v5", 3, "standard", false, "P10"),
    ...disks,
    { kind: "cassandra", role: "Azure Managed Instance for Apache Cassandra", group: "Data", region, sku: "Standard_D32s_v4", quantity: 5, hoursPerMonth: 730, disksPerNode: 2, diskGb: 1024 },
    { kind: "redis", role: "Azure Managed Redis B20", group: "Cache", region, tier: "Balanced", sku: "B20", quantity: 1, ha: true, model: "ri-3", riBilling: "monthly", hoursPerMonth: 730 },
    { kind: "redis", role: "Azure Managed Redis B10", group: "Cache", region, tier: "Balanced", sku: "B10", quantity: 2, ha: false, model: "payg", hoursPerMonth: 730 },
    { kind: "meter", role: "SQL Database GP 4 vCore", group: "Data", region, serviceName: "SQL Database", productIncludes: "General Purpose - Compute Gen5", skuEquals: "4 vCore", serviceFamily: "Databases", hoursPerMonth: 730, quantity: 1 },
    { kind: "storage", role: "Hot blob, 2 TB", group: "Storage", region, access: "Hot", redundancy: "LRS", gb: 2048 },
    { kind: "bandwidth", role: "Internet egress 2 TB", group: "Network", region, mode: "internet", gb: 2048 },
    meter(region, "Key Vault operations", "Security", "Key Vault", "", "Operations", "Security", "", 100),
    meter(region, "Defender for Servers P2", "Security", "Microsoft Defender for Cloud", "Microsoft Defender for Servers", "Standard P2", "Security"),
    meter(region, "Azure Bastion Standard", "Access", "Azure Bastion", "", "Standard Gateway", "Networking"),
    meter(region, "Log Analytics ingestion", "Operations", "Log Analytics", "", "Data Ingestion", "Management and Governance", "", 600),
  ];
}

function vm(
  region: string,
  role: string,
  group: string,
  sku: string,
  quantity: number,
  model: string,
  disks: WorkDraft[],
  os = "linux",
  egress?: { mode: string; gb: number; destination: string },
): WorkDraft {
  return { kind: "vm", role, group, region, sku, quantity, os, model, riBilling: "monthly", hoursPerMonth: 730, disks, egress };
}

function aks(region: string, role: string, group: string, sku: string, nodes: number, tier: string, includeClusterFee = true, disk = "P20"): WorkDraft {
  return {
    kind: "aks",
    role,
    group,
    region,
    sku,
    nodes,
    clusters: 1,
    tier,
    includeClusterFee,
    os: "linux",
    model: "ri-3",
    riBilling: "monthly",
    hoursPerMonth: 730,
    osDisk: { series: disk.startsWith("E") ? "standard-ssd" : "premium", size: disk, redundancy: "LRS" },
  };
}

function disk(region: string, role: string, group: string, series: "premium" | "standard-ssd" | "standard-hdd", size: string, count: number): WorkDraft {
  return { kind: "disk", role, group, region, series, size, redundancy: "LRS", count, quantity: count };
}

function meter(
  region: string,
  role: string,
  group: string,
  serviceName: string,
  productIncludes: string,
  meterIncludes: string,
  serviceFamily: string,
  skuIncludes = "",
  usage = 1,
): WorkDraft {
  return {
    kind: "meter",
    role,
    group,
    region,
    serviceName,
    productIncludes,
    meterIncludes,
    skuIncludes,
    serviceFamily,
    usage,
    quantity: 1,
    hoursPerMonth: 730,
  };
}
