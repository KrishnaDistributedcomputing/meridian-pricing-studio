import { regionLabel, REGIONS } from "./azure/regions";
import type { NetworkBox } from "./calculator/networks";
import { diskSizes, DISK_SERIES_LABEL } from "./disks";

export type CalculatorLine = {
  service: string;
  role: string;
  sku: string;
  region: string;
  quantity: number;
  settings: { label: string; value: string | number }[];
  notes: string;
};
export type CalculatorPlan = {
  name: string;
  currency: string;
  lines: CalculatorLine[];
  canvas?: {
    /** One service per Costing line, in the same order. */
    services: { id: string; x: number; y: number; name: string }[];
    networks: NetworkBox[];
    edges: { from: string; to: string }[];
  };
};

export type Field = {
  key: string;
  label: string;
  initial: string;
  kind: "text" | "number" | "choice" | "vm";
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
};
export type Service = {
  id: string;
  name: string;
  description: string;
  units: string;
  fields: Field[];
};

function choose(key: string, label: string, options: string[]): Field {
  return { key, label, kind: "choice", initial: options[0], options };
}
function amount(key: string, label: string, initial: number, min = 0, max = 1e12, step = 1): Field {
  return { key, label, kind: "number", initial: String(initial), min, max, step };
}
function text(key: string, label: string): Field {
  return { key, label, kind: "text", initial: "" };
}

const vmSize: Field = { key: "sku", label: "VM size", kind: "vm", initial: "Standard_D4s_v5" };
const hours = amount("hours", "Hours per month", 730, 1, 744);
const plan = choose("plan", "Purchase option", ["Pay as you go", "1-year reservation", "3-year reservation"]);
const computePlan = choose("plan", "Purchase option", [...plan.options!, "1-year savings plan", "3-year savings plan", "Spot"]);
const payment = choose("payment", "Billing frequency", ["Monthly", "Upfront"]);
const diskOptions = (["premium", "standard-ssd", "standard-hdd"] as const).flatMap((series) =>
  diskSizes(series).map(({ sku, gib }) => `${sku} · ${DISK_SERIES_LABEL[series]} · ${gib} GiB`),
);

export const SERVICES: Service[] = [
  {
    id: "vm", name: "Virtual Machines", description: "Size, OS, licensing and runtime", units: "VMs",
    fields: [vmSize, choose("os", "Operating system", ["Linux", "Windows Server"]),
      choose("license", "Windows licensing", ["License included", "Azure Hybrid Benefit"]),
      hours, computePlan, payment, choose("osDisk", "OS disk per VM", ["Price separately", ...diskOptions])],
  },
  {
    id: "disk", name: "Managed Disks", description: "Disk tier, capacity and redundancy", units: "Disks",
    fields: [{ ...choose("sku", "Disk SKU", diskOptions), initial: diskOptions.find((label) => label.startsWith("P10 "))! },
      choose("replicas", "Redundancy", ["LRS", "ZRS"]), amount("operations", "Operations per disk / month", 0)],
  },
  {
    id: "sql", name: "Azure SQL Database", description: "General Purpose, provisioned vCores", units: "Databases",
    fields: [choose("sku", "Compute SKU", [2, 4, 6, 8, 10, 12, 16, 24, 32].map((v) => `GP_Gen5_${v}`)),
      amount("storage", "Data storage per DB (GB)", 128, 1, 1024),
      choose("license", "SQL licensing", ["License included", "Azure Hybrid Benefit"]),
      choose("zone", "Zone redundant", ["No", "Yes"]), hours, plan, payment],
  },
  {
    id: "blob", name: "Blob Storage", description: "Access tier, replication and usage", units: "Storage accounts",
    fields: [choose("sku", "Account SKU", ["Standard_LRS", "Standard_ZRS", "Standard_GRS", "Standard_RAGRS"]),
      choose("tier", "Access tier", ["Hot", "Cool", "Cold", "Archive"]), amount("capacity", "Capacity per account (GB)", 1000, 1),
      amount("reads", "Reads per account / month", 0), amount("writes", "Writes per account / month", 0)],
  },
  {
    id: "aks", name: "Azure Kubernetes Service", description: "Cluster tier, node pool and disks", units: "Clusters",
    fields: [vmSize, choose("tier", "Control plane", ["Standard", "Free", "Premium"]),
      amount("nodes", "Linux nodes per cluster", 3, 1, 1000), hours,
      choose("osDisk", "OS disk per node", ["Price separately", ...diskOptions]), plan, payment],
  },
  {
    id: "app", name: "App Service", description: "Plan size, workers and platform", units: "Worker instances",
    fields: [choose("sku", "Plan SKU", ["P1v3", "P2v3", "P3v3", "B1", "B2", "B3", "S1", "S2", "S3"]),
      choose("os", "Operating system", ["Linux", "Windows"]), hours],
  },
  {
    id: "monitor", name: "Log Analytics", description: "Daily ingestion and retention", units: "Workspaces",
    fields: [choose("sku", "Workspace SKU", ["PerGB2018"]), amount("daily", "GB per workspace / day", 5, 0.01, 1e9, 0.01),
      amount("days", "Days per month", 30, 1, 31), amount("retention", "Analytics retention (days)", 31, 31, 730)],
  },
  {
    id: "network", name: "Bandwidth", description: "Outbound volume and destination", units: "Transfer paths",
    fields: [choose("sku", "Transfer meter", ["Internet egress", "Inter-region transfer"]),
      choose("destination", "Destination region", REGIONS.filter((r) => r.id !== "global").map((r) => r.name)),
      amount("traffic", "GB per path / month", 100, 0.01, 1e12, 0.01)],
  },
  {
    id: "catalog", name: "Other Azure service", description: "Search retail meters or enter a SKU", units: "Resources",
    fields: [text("service", "Azure service"), text("sku", "SKU or meter"), text("product", "Product / tier"),
      text("meter", "Meter name"), text("unit", "Billing unit"), amount("usage", "Units per resource / month", 1, 0.000001, 1e12, 0.000001)],
  },
];

export type Draft = {
  service: Service;
  role: string;
  region: string;
  quantity: string;
  values: Record<string, string>;
  notes: string;
};

export function newDraft(service: Service, region: string): Draft {
  return {
    service, role: service.id === "catalog" ? "" : service.name, region, quantity: "1", notes: "",
    values: Object.fromEntries(service.fields.map((field) => [field.key, field.initial])),
  };
}

export function activeFields({ service, values }: Draft) {
  return service.fields.filter(({ key }) => {
    if (key === "payment") return /reservation|savings plan/.test(values.plan);
    if (key === "license" && service.id === "vm") return values.os === "Windows Server";
    if (key === "destination") return values.sku === "Inter-region transfer";
    return true;
  });
}

export function validateDraft(draft: Draft): string | null {
  const { service, values, role, quantity, region } = draft;
  if (!role.trim()) return "Give this line a workload name.";
  if (!REGIONS.some((item) => item.id === region && (region !== "global" || service.id === "catalog"))) return "Choose a region.";
  if (!Number.isInteger(Number(quantity)) || Number(quantity) < 1 || Number(quantity) > 1000000) return "Enter a whole quantity from 1 to 1,000,000.";
  for (const { key, label, kind, options, min, max, step } of activeFields(draft)) {
    const value = values[key]?.trim();
    if (!value) return `Complete the field “${label}”.`;
    if (options && !options.includes(value)) return `Choose a listed option for ${label}.`;
    if (kind === "vm" && !/^(Standard|Basic)_[A-Za-z0-9_-]+$/i.test(value)) return "Choose a VM size from the list.";
    if (kind === "number") {
      const number = Number(value);
      const precision = Math.round(-Math.log10(step ?? 1));
      if (!Number.isFinite(number) || number < (min ?? 0) || number > (max ?? Infinity) || Number(number.toFixed(precision)) !== number) {
        return `Check the value for ${label}.`;
      }
    }
  }
  if (service.id === "blob" && values.sku === "Standard_ZRS" && values.tier === "Archive") return "Archive requires LRS, GRS or RA-GRS. Change the tier or the account SKU.";
  if (service.id === "disk" && values.sku.includes("Standard HDD") && values.replicas === "ZRS") return "Choose LRS for Standard HDD or select an SSD for ZRS.";
  if (service.id === "network" && values.sku === "Inter-region transfer" && values.destination === regionLabel(region)) return "Select a destination different from the source region.";
  return null;
}

/** The review and the workbook use the same values, excluding controls hidden by a later choice. */
export function calculatorLine(draft: Draft): CalculatorLine {
  const error = validateDraft(draft);
  if (error) throw new Error(error);
  const { service, role, values, quantity, notes, region } = draft;
  const settings: CalculatorLine["settings"] = [
    { label: "Region ID", value: region }, { label: "Quantity unit", value: service.units },
  ];
  if (service.id === "sql") {
    settings.push({ label: "Compute", value: "Single database · General Purpose · Provisioned · Standard-series (Gen5)" },
      { label: "vCores per database", value: Number(values.sku.split("_").at(-1)) });
  }
  for (const field of activeFields(draft)) {
    if (field.key === "service") continue;
    const raw = values[field.key].trim();
    settings.push({ label: field.label, value: field.kind === "number" ? Number(raw) : raw });
  }
  return {
    service: service.id === "catalog" ? values.service.trim() : service.name,
    role: role.trim(), region: regionLabel(region), quantity: Number(quantity), notes: notes.trim(),
    sku: service.id === "disk" ? values.sku.split(" · ")[0] : values.sku.trim(), settings,
  };
}
