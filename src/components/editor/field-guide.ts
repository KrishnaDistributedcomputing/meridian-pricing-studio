import { diskSizes, type DiskSeries } from "@/lib/disks";
import type { BomLine } from "@/lib/pricing/types";

export const counts = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 50, 100];
export const volumes = [0, 10, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 50000];
export const schedules = [
  { value: 0, label: "0 h · Off" },
  { value: 160, label: "160 h · 8 h × 20 days" },
  { value: 176, label: "176 h · 8 h × 22 days" },
  { value: 220, label: "220 h · 10 h × 22 days" },
  { value: 360, label: "360 h · 12 h × 30 days" },
  { value: 730, label: "730 h · Average month" },
  { value: 744, label: "744 h · 31 days" },
];

export const commitment = {
  help: "Pay as you go bills usage. A reservation buys a term. A savings plan commits hourly spend. Spot capacity can be interrupted.",
  example: "Compare a 1-year reservation with pay as you go for a server that runs all day.",
};
export const billing = {
  help: "Choose when to pay for a reservation.",
  example: "A 1,200 annual commitment costs 100 a month or 1,200 upfront.",
};
export const recovery = {
  help: "Select another region to include protection, replica disks and changed data transfer. Price failover compute separately.",
  example: "Two protected VMs at the default 50 GB each replicate 100 GB per month.",
};

export function diskChoices(series: DiskSeries[]) {
  return series.flatMap(diskSizes).map(({ sku, gib }) => ({
    value: sku, label: sku + " · " + gib.toLocaleString("en-US") + " GiB",
  }));
}

// Examples of Azure retail SKU names. The quote request checks regional pricing.
export const redisSizes: Record<string, string[]> = {
  Balanced: ["B0", "B1", "B3", "B5", "B10", "B20", "B50", "B100", "B150", "B250", "B350", "B500", "B700", "B1000"],
  "Memory Optimized": ["M10", "M20", "M50", "M100", "M150", "M250", "M350", "M500", "M700", "M1000", "M1500", "M2000"],
  "Compute Optimized": ["X1", "X3", "X5", "X10", "X20", "X50", "X100", "X150", "X250", "X350", "X500", "X700"],
  "Flash Optimized": ["A250", "A500", "A700", "A1000", "A1500", "A2000", "A4500"],
};
export const sqlSizes = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 24, 32, 40, 80].flatMap(n =>
  [n + " vCore", n + " vCore Zone Redundancy"]);
export const cassandraSizes = ["D8s_v4", "D16s_v4", "D32s_v4", "E8s_v4", "E16s_v4", "E32s_v4"]
  .map(size => ({ value: "Standard_" + size, label: size }))
  .concat(["D4s_v5", "D8s_v5", "D16s_v5", "D32s_v5", "E8s_v5", "E16s_v5", "E32s_v5"].map(size =>
    ({ value: "Apache_Cassandra_Standard_" + size, label: size })));

export function lineGuide(line: BomLine, hours: boolean) {
  if (hours) return {
    help: "Enter hours in use for one unit. Reserved capacity can still cost the full term.",
    example: "8 hours × 22 days = 176 hours.",
    presets: schedules,
  };
  switch (line.kind) {
    case "vm": return { help: "Count VMs of this size. Bundled disks and outbound traffic keep their separate totals.",
      example: "Two VMs at 160 hours each use 320 VM-hours.", presets: counts };
    case "aks": return { help: "Count worker VMs in this pool. The cluster fee is separate.",
      example: "Three nodes running 730 hours use 2,190 node-hours.", presets: counts };
    case "cassandra": return { help: "Count database nodes. Each uses the disk configuration on this line.",
      example: "Three nodes with two disks each use six disks.", presets: counts };
    case "redis": return { help: "Count caches. The high availability setting already accounts for replication.",
      example: "For one cache with a replica, enter 1.", presets: counts };
    case "disk": return { help: "Count provisioned disks of this size.",
      example: "Two hosts with two disks each need four disks.", presets: counts };
    case "bandwidth": return { help: "Total data sent over this route each month.",
      example: "10 GB a day × 30 days = 300 GB.", presets: volumes };
    case "storage": return { help: "Count copies of this storage allocation.",
      example: "Two copies of 500 GB represent 1,000 GB.", presets: counts };
    default: return { help: "Quantity multiplies the usage configured for this line. Check the billing unit in the description.",
      example: "For two identical deployments with the same usage, enter 2.", presets: counts };
  }
}

export function aksPoolDraft(input: {
  role: string; region: string; sku: string; nodes: number; tier: string; fee: boolean; disk: string;
}) {
  const { role, region, sku, nodes, tier, fee, disk } = input;
  return {
    kind: "aks", role, region, sku, nodes, clusters: 1, tier, includeClusterFee: fee,
    os: "linux", model: "ri-3", riBilling: "monthly", hoursPerMonth: 730,
    // An omitted disk count follows the current pool size, including inline edits.
    osDisk: { series: disk.startsWith("E") ? "standard-ssd" : "premium", size: disk, redundancy: "LRS" },
  };
}
