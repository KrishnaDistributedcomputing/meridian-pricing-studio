import type { RetailItem } from "./azure/client";
import { HOURS_PER_MONTH } from "./pricing/types";

export type DiskSeries = "premium" | "standard-ssd" | "standard-hdd" | "premium-v2" | "ultra";
export type Redundancy = "LRS" | "ZRS";

export const DISK_SERIES_LABEL: Record<DiskSeries, string> = {
  premium: "Premium SSD",
  "standard-ssd": "Standard SSD",
  "standard-hdd": "Standard HDD",
  "premium-v2": "Premium SSD v2",
  ultra: "Ultra Disk",
};

export const DISK_PRODUCT: Record<Exclude<DiskSeries, "premium-v2" | "ultra">, string> = {
  premium: "Premium SSD Managed Disks",
  "standard-ssd": "Standard SSD Managed Disks",
  "standard-hdd": "Standard HDD Managed Disks",
};

export type DiskSize = { sku: string; gib: number };

const PREMIUM: DiskSize[] = [
  ["P1", 4],
  ["P2", 8],
  ["P3", 16],
  ["P4", 32],
  ["P6", 64],
  ["P10", 128],
  ["P15", 256],
  ["P20", 512],
  ["P30", 1024],
  ["P40", 2048],
  ["P50", 4096],
  ["P60", 8192],
  ["P70", 16384],
  ["P80", 32767],
].map(([sku, gib]) => ({ sku: String(sku), gib: Number(gib) }));

const SSD: DiskSize[] = [
  ["E1", 4],
  ["E2", 8],
  ["E3", 16],
  ["E4", 32],
  ["E6", 64],
  ["E10", 128],
  ["E15", 256],
  ["E20", 512],
  ["E30", 1024],
  ["E40", 2048],
  ["E50", 4096],
  ["E60", 8192],
  ["E70", 16384],
  ["E80", 32767],
].map(([sku, gib]) => ({ sku: String(sku), gib: Number(gib) }));

const HDD: DiskSize[] = [
  ["S4", 32],
  ["S6", 64],
  ["S10", 128],
  ["S15", 256],
  ["S20", 512],
  ["S30", 1024],
  ["S40", 2048],
  ["S50", 4096],
  ["S60", 8192],
  ["S70", 16384],
  ["S80", 32767],
].map(([sku, gib]) => ({ sku: String(sku), gib: Number(gib) }));

export function diskSizes(series: DiskSeries): DiskSize[] {
  if (series === "premium") return PREMIUM;
  if (series === "standard-ssd") return SSD;
  if (series === "standard-hdd") return HDD;
  return [];
}

export function diskGib(series: DiskSeries, sku: string): number | null {
  return diskSizes(series).find((size) => size.sku === sku)?.gib ?? null;
}

// Maximum paid transactions per hour per Standard SSD, LRS then ZRS.
// https://azure.microsoft.com/en-us/pricing/details/managed-disks/
const SSD_CAP: Record<string, [number, number]> = {
  E1: [13_600, 15_600], E2: [26_800, 30_800], E3: [53_200, 61_200],
  E4: [86_800, 122_000], E6: [162_400, 228_800], E10: [294_400, 428_000],
  E15: [548_000, 796_800], E20: [1_004_000, 1_475_200], E30: [1_658_400, 2_477_600],
  E40: [1_786_000, 2_689_400], E50: [3_156_800, 4_811_200], E60: [5_555_000, 8_487_800],
  E70: [8_758_600, 14_706_200], E80: [18_956_800, 29_412_400],
};

/** Total monthly transactions, distributed evenly over the disks and hours. */
export function billableDiskOperations(size: string, redundancy: string, monthlyOperations: number, diskCount = 1) {
  const cap = SSD_CAP[size]?.[redundancy === "ZRS" ? 1 : 0];
  return cap ? Math.min(monthlyOperations, cap * HOURS_PER_MONTH * diskCount) : monthlyOperations;
}

/** Prefer the regional transactions meter to the older size-specific aliases. */
export function diskOperationsMeter(items: RetailItem[], size: string, redundancy: string): RetailItem | undefined {
  const product = size.startsWith("E") ? DISK_PRODUCT["standard-ssd"] : DISK_PRODUCT["standard-hdd"];
  const rows = items.filter((r) => r.productName === product && r.type === "Consumption");
  const shared = rows.filter((r) => r.meterName === `Disk Transactions ${redundancy} Disk Operations`);
  const sku = `${size} ${redundancy}`;
  const candidates = shared.length ? shared : rows.filter((r) => r.meterName === `${sku} Disk Operations` ||
    (r.skuName === sku && r.meterName === `${size} Disk Operations`));
  const [meter] = candidates;
  if (candidates.length !== 1 || !/^(10K|10,?000)( Operations)?$/i.test(meter.unitOfMeasure) ||
      meter.tierMinimumUnits !== 0 || !Number.isFinite(meter.retailPrice) || meter.retailPrice <= 0) return;
  return meter;
}

// Provisioned performance limits per disk. The free Premium v2 allowances
// come from the regional meter tiers, independent of these input limits.
// https://learn.microsoft.com/azure/virtual-machines/disks-types
export function performanceLimits(series: DiskSeries, gib: number, iops: number) {
  const ultra = series === "ultra";
  return {
    minGiB: ultra ? 4 : 1,
    maxGiB: 65_536,
    minIops: ultra ? 100 : 3_000,
    maxIops: ultra ? Math.min(400_000, gib * 1_000) : Math.min(80_000, Math.max(3_000, gib * 500)),
    minMbps: ultra ? 1 : 125,
    maxMbps: Math.min(ultra ? 10_000 : 2_000, Math.floor(iops / 4)),
  };
}
