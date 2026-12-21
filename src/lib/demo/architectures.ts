import { costLine } from "@/lib/pricing/engine";
import type { BomLine, PricingModel } from "@/lib/pricing/types";

export type DemoModel = "payg" | "year-1" | "ri-3";

export type DemoLine = {
  role: string;
  spec: string;
  quantity: string;
  payg: number;
  ri1: number;
  sp1: number | null;
  ri3: number;
};

export type DemoArchitecture = {
  id: string;
  kicker: string;
  title: string;
  persona: string;
  workload: string;
  region: string;
  summary: string;
  templateId: string;
  lines: DemoLine[];
};

const DOC = { eaDiscountPct: 0, devTest: false, hybridBenefit: false };

function monthly(model: PricingModel, rates: { payg: number; sp1?: number; ri1?: number; ri3?: number }, quantity: number): number {
  const line: BomLine = {
    id: model,
    kind: "vm",
    serviceName: "Virtual Machines",
    serviceFamily: "Compute",
    role: "",
    group: "",
    notes: "",
    region: "canadacentral",
    quantity,
    hoursPerMonth: 730,
    model,
    riBilling: "monthly",
    hybridBenefit: false,
    spec: "",
    sku: null,
    prices: { standard: { unit: "hour", payg: rates.payg, sp1: rates.sp1, ri1: rates.ri1, ri3: rates.ri3 } },
    components: [],
    pricedCurrency: "USD",
    priceSource: "snapshot",
    pricedAt: null,
    draft: {},
  };
  return costLine(line, DOC).monthly;
}

function priced(role: string, spec: string, quantity: string, rates: { payg: number; sp1?: number; ri1?: number; ri3?: number }, count: number): DemoLine {
  const payg = monthly("payg", rates, count);
  return {
    role,
    spec,
    quantity,
    payg,
    ri1: rates.ri1 == null ? payg : monthly("ri-1", rates, count),
    sp1: rates.sp1 == null ? null : monthly("sp-1", rates, count),
    ri3: rates.ri3 == null ? payg : monthly("ri-3", rates, count),
  };
}

function flat(role: string, spec: string, quantity: string, amount: number): DemoLine {
  return { role, spec, quantity, payg: amount, ri1: amount, sp1: null, ri3: amount };
}

const D4 = { payg: 0.214, sp1: 0.1456484, ri1: 1157, ri3: 2221 };
const D8 = { payg: 0.428, ri1: 2313, ri3: 4443 };
const NC = { payg: 0.526, ri1: 2709, ri3: 5198 };
const POSTGRES = { payg: 0.396, ri1: 2076, ri3: 4152 };
const REDIS = { payg: 0.343, ri1: 1953, ri3: 4056 };
const CASSANDRA = { payg: 0.756 };

export const ARCHITECTURES: DemoArchitecture[] = [
  {
    id: "web",
    kicker: "01 · Canada Central",
    title: "Enterprise web app + PostgreSQL",
    persona: "Solutions architect",
    workload: "Customer web",
    region: "Canada Central",
    summary: "Two D4s v5 app servers, Premium SSD v2 data disks, a 4 vCore PostgreSQL Flexible Server, a Standard load balancer, and outbound egress.",
    templateId: "web-postgres",
    lines: [
      priced("App tier", "Standard_D4s_v5 · Linux · 730 hours", "2", D4, 2),
      flat("Data disks", "Premium SSD v2 · 2 × 256 GiB capacity", "2", 45.23),
      priced("PostgreSQL Flexible Server", "General Purpose Ddsv5 · 4 vCore", "1", POSTGRES, 1),
      flat("Load balancer", "Standard included rules", "1", 18.25),
      flat("Outbound egress", "500 GB internet, Microsoft network with 100 GB included", "500 GB", 34.8),
    ],
  },
  {
    id: "aks",
    kicker: "02 · Canada Central",
    title: "Production AKS microservices",
    persona: "Platform engineer",
    workload: "Microservices",
    region: "Canada Central",
    summary: "A Standard cluster with a D4s v5 system pool and a D8s v5 user pool, Managed Redis, Premium SSD volumes, and internet egress.",
    templateId: "aks-prod",
    lines: [
      priced("System pool", "3 × Standard_D4s_v5", "3", D4, 3),
      flat("Cluster charge", "AKS Standard uptime", "1", 73),
      priced("User pool", "4 × Standard_D8s_v5", "4", D8, 4),
      priced("Managed Redis", "Balanced B10 · primary and replica", "2", REDIS, 2),
      flat("Persistent volumes", "4 × Premium SSD P30", "4", 540.68),
      flat("Outbound egress", "1 TB internet, Microsoft network with 100 GB included", "1 TB", 78.3),
    ],
  },
  {
    id: "ai",
    kicker: "03 · Canada Central + East US",
    title: "Enterprise AI / RAG workload",
    persona: "AI platform lead",
    workload: "Retrieval and inference",
    region: "Canada Central + East US",
    summary: "Orchestration on D4s v5, an optional NC4as T4 v3 GPU, hot storage, private endpoints, and a modest egress allowance.",
    templateId: "ai-rag",
    lines: [
      priced("Orchestration", "2 × Standard_D4s_v5", "2", D4, 2),
      priced("GPU inference", "1 × Standard_NC4as_T4_v3 · East US", "1", NC, 1),
      flat("Corpus storage", "Hot LRS blob · 2 TB · sample", "2 TB", 46),
      flat("Private endpoints", "2 endpoints · sample list rate", "2", 14.6),
      flat("Outbound egress", "200 GB internet, Microsoft network with 100 GB included", "200 GB", 8.7),
    ],
  },
  {
    id: "data",
    kicker: "04 · Canada Central",
    title: "Data and analytics platform",
    persona: "Data platform owner",
    workload: "Cassandra + lake",
    region: "Canada Central",
    summary: "Managed Cassandra on E8s v5 workers, Premium data disks, a hot analytics lake, and cross-region backup transfer to Canada East.",
    templateId: "data-platform",
    lines: [
      priced("Cassandra workers", "3 × Standard_E8s_v5", "3", CASSANDRA, 3),
      flat("Data disks", "6 × Premium SSD P30", "6", 811.02),
      flat("Analytics lake", "Hot LRS blob · 5 TB · sample", "5 TB", 115),
      flat("Cross-region backup", "1 TB to Canada East", "1 TB", 20),
    ],
  },
];

export const DEMO_STEPS = [
  ...ARCHITECTURES.map((architecture) => ({ id: architecture.id, label: architecture.title.replace("Enterprise ", "").replace("Production ", "") })),
  { id: "optimize", label: "Optimize & share" },
];

export function lineAmount(line: DemoLine, model: DemoModel): number {
  if (model === "ri-3") return line.ri3;
  if (model === "year-1") return line.ri1;
  return line.payg;
}

export function architectureTotal(lines: DemoLine[], model: DemoModel): number {
  return round(lines.reduce((sum, line) => sum + lineAmount(line, model), 0));
}

export function savingsAgainstPayg(lines: DemoLine[], model: DemoModel): { payg: number; selected: number; delta: number; ratio: number | null } {
  const payg = architectureTotal(lines, "payg");
  const selected = architectureTotal(lines, model);
  const delta = round(payg - selected);
  return { payg, selected, delta, ratio: payg > 0 ? delta / payg : null };
}

export function savingsPlanTotal(lines: DemoLine[]): number | null {
  const rated = lines.filter((line) => line.sp1 != null);
  if (!rated.length) return null;
  return round(rated.reduce((sum, line) => sum + (line.sp1 as number), 0));
}

export function moveDemoStep(index: number, key: string, length: number): number {
  if (key === "ArrowRight") return Math.min(index + 1, length - 1);
  if (key === "ArrowLeft") return Math.max(index - 1, 0);
  return index;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
