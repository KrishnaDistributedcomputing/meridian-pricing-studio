import PRICED_SKUS from "./azure-vm-skus.json";
import { decodeSku, ioBand, memoryRatio, type SkuDecode } from "./decode";
import microsoftSnapshot from "./azure-sku-specs.json";

export type SpecSource = "catalog" | "derived";
export type ComputeClass = "burstable" | "shared" | "constrained" | "dedicated";

export type VmSpec = {
  sku: string;
  vcpus: number;
  memoryGiB: number;
  memorySource: SpecSource;
  architecture: SkuDecode["architecture"];
  generation: string;
  generationSource: SpecSource;
  acus: number | null;
  gpus: number;
  gpuName: string | null;
  gpuSource: SpecSource;
  maxNics: number;
  rdma: boolean;
  acceleratedNetworking: boolean | null;
  networkSource: SpecSource;
  tempDiskGiB: number;
  tempSource: SpecSource;
  maxDataDisks: number;
  premiumStorage: boolean;
  iops: number;
  throughputMiBps: number;
  ioSource: SpecSource;
  computeClass: ComputeClass;
  seriesTag: string;
  computeNote: string;
  advertisedVcpus: number;
  constrainedVcpus: number | null;
  decode: SkuDecode;
};

/** Sizes called out in search, the explorer, and the about page. */
export const SHARED_SIZE_EXAMPLES = [
  "Standard_B1s",
  "Standard_B1ls",
  "Standard_B1ms",
  "Standard_B2s",
  "Standard_B2ms",
  "Standard_B4ms",
  "Standard_B8ms",
  "Standard_B2s_v2",
  "Standard_B2as_v2",
  "Standard_B2ps_v2",
  "Standard_A2_v2",
  "Standard_E4-2s_v5",
] as const;

const CATALOG_MEMORY: Record<string, number> = {
  Standard_B1s: 1,
  Standard_B1ls: 0.5,
  Standard_B1ms: 2,
  Standard_B2s: 4,
  Standard_B2ms: 8,
  Standard_B4ms: 16,
  Standard_B8ms: 32,
  Standard_B12ms: 48,
  Standard_B16ms: 64,
  Standard_B20ms: 80,
  Standard_NC4as_T4_v3: 28,
  Standard_NC8as_T4_v3: 56,
  Standard_NC16as_T4_v3: 110,
  Standard_NC64as_T4_v3: 440,
  Standard_M8ms: 218.75,
  Standard_M16ms: 437.5,
  Standard_M32ms: 875,
  Standard_M64ms: 1792,
  Standard_M128ms: 3892,
};

const GPU: Record<string, { count: number; name: string }> = {
  Standard_NC4as_T4_v3: { count: 1, name: "NVIDIA T4" },
  Standard_NC8as_T4_v3: { count: 1, name: "NVIDIA T4" },
  Standard_NC16as_T4_v3: { count: 1, name: "NVIDIA T4" },
  Standard_NC64as_T4_v3: { count: 4, name: "NVIDIA T4" },
};

type MicrosoftValue = number | boolean | string | null;
export type MicrosoftSpec = {
  vcpus: number | null; vcpusAvailable: number | null; memoryGiB: number | null; acus: number | null; gpus: number | null;
  maxDataDisks: number | null; maxNics: number | null; premiumIO: boolean | null; acceleratedNetworking: boolean | null;
  rdma: boolean | null; architecture: string | null; hyperVGenerations: string | null; tempDiskGiB: number | null;
  uncachedIops: number | null; uncachedMBps: number | null; lowPriority: boolean | null; capacityReservation: boolean | null; family: string | null;
};
const MICROSOFT = microsoftSnapshot as { generatedAt: string | null; fields: string[]; skus: Record<string, MicrosoftValue[]> };
const MICROSOFT_KEYS = new Map(Object.keys(MICROSOFT.skus).map((name) => [name.toLowerCase(), name]));
const KNOWN_NAMES = new Map(
  [...PRICED_SKUS.skus, ...Object.keys(MICROSOFT.skus), ...SHARED_SIZE_EXAMPLES].map((name) => [name.toLowerCase(), name]),
);

/**
 * The size's name in Azure's own casing, so `standard_d4s_v5` and `Standard_D4s_v5` are the same size.
 * Names Meridian doesn't know keep their casing, with only the Standard/Basic prefix fixed.
 */
export function canonicalSku(sku: string): string {
  const trimmed = sku.trim();
  const known = KNOWN_NAMES.get(trimmed.toLowerCase());
  if (known) return known;
  return trimmed.replace(/^(standard|basic)_/i, (_, tier: string) => `${tier[0].toUpperCase()}${tier.slice(1).toLowerCase()}_`);
}

/** Published values for one size from Microsoft's Resource SKUs API, or null when the snapshot doesn't have it. */
export function microsoftSpec(sku: string): MicrosoftSpec | null {
  const key = MICROSOFT_KEYS.get(sku.toLowerCase());
  const row = key ? MICROSOFT.skus[key] : undefined;
  if (!row) return null;
  return Object.fromEntries(MICROSOFT.fields.map((field, index) => [field, row[index] ?? null])) as MicrosoftSpec;
}

const POPULAR = buildPopular();
/** Every size Meridian can search: the curated list first, then everything Microsoft publishes. */
const ALL_SPECS = buildAll();

export function getVmSpec(sku: string): VmSpec {
  const derived = derivedSpec(canonicalSku(sku));
  const ms = microsoftSpec(derived.sku);
  return ms ? withMicrosoft(derived, ms) : derived;
}

/** Overlay Microsoft's published figures on the name-derived estimate; anything missing stays derived. */
export function withMicrosoft(spec: VmSpec, ms: MicrosoftSpec): VmSpec {
  const vcpus = ms.vcpusAvailable ?? ms.vcpus;
  const io = ms.maxDataDisks != null || ms.uncachedIops != null;
  return {
    ...spec,
    vcpus: vcpus ?? spec.vcpus,
    memoryGiB: ms.memoryGiB ?? spec.memoryGiB,
    memorySource: ms.memoryGiB != null ? "catalog" : spec.memorySource,
    // Microsoft says only x64 or Arm64; the name tells Intel from AMD, so keep it unless the two disagree.
    architecture: ms.architecture === "Arm64" ? "Arm64" : ms.architecture === "x64" && spec.architecture === "Arm64" ? "Intel x64" : spec.architecture,
    generation: ms.hyperVGenerations ? ms.hyperVGenerations.split(",").map((g) => g.trim()).join(" and ") : spec.generation,
    generationSource: ms.hyperVGenerations ? "catalog" : spec.generationSource,
    acus: ms.acus ?? spec.acus,
    gpus: ms.gpus ?? spec.gpus,
    gpuSource: ms.gpus != null ? "catalog" : spec.gpuSource,
    maxNics: ms.maxNics ?? spec.maxNics,
    rdma: ms.rdma ?? spec.rdma,
    acceleratedNetworking: ms.acceleratedNetworking ?? spec.acceleratedNetworking,
    networkSource: ms.acceleratedNetworking != null || ms.maxNics != null ? "catalog" : spec.networkSource,
    tempDiskGiB: ms.tempDiskGiB ?? spec.tempDiskGiB,
    tempSource: ms.tempDiskGiB != null ? "catalog" : spec.tempSource,
    maxDataDisks: ms.maxDataDisks ?? spec.maxDataDisks,
    premiumStorage: ms.premiumIO ?? spec.premiumStorage,
    iops: ms.uncachedIops ?? spec.iops,
    throughputMiBps: ms.uncachedMBps ?? spec.throughputMiBps,
    ioSource: io ? "catalog" : spec.ioSource,
    advertisedVcpus: ms.vcpus ?? spec.advertisedVcpus,
    constrainedVcpus: ms.vcpus != null && vcpus != null && vcpus < ms.vcpus ? vcpus : spec.constrainedVcpus,
  };
}

function derivedSpec(sku: string): VmSpec {
  const decoded = decodeSku(sku) ?? fallbackDecode(sku);
  const sizing = decoded.constrained != null ? { ...decoded, vcpus: decoded.advertisedVcpus } : decoded;
  const catalogMemory = CATALOG_MEMORY[decoded.sku];
  const memoryGiB = catalogMemory ?? roundMemory(sizing.vcpus * memoryRatio(decoded));
  const io = ioBand(sizing.vcpus);
  const temp = tempDisk(sizing);
  const gpu = GPU[decoded.sku];
  const premium = decoded.featureLetters.includes("s") || decoded.family !== "A";
  const rdma = decoded.featureLetters.includes("r") || decoded.family === "HB" || decoded.family === "HC" || decoded.family === "HX";
  const accelerated = acceleratedNetworking(sizing);
  const computeClass = classOf(decoded);
  return {
    sku: decoded.sku,
    vcpus: decoded.vcpus,
    memoryGiB,
    memorySource: catalogMemory != null ? "catalog" : "derived",
    architecture: decoded.architecture,
    generation: hyperv(decoded),
    generationSource: decoded.family === "A" && decoded.version === 2 ? "catalog" : "derived",
    acus: null,
    gpus: gpu?.count ?? (decoded.accelerator ? 1 : 0),
    gpuName: gpu?.name ?? decoded.accelerator,
    gpuSource: gpu ? "catalog" : "derived",
    maxNics: io.nics,
    rdma,
    acceleratedNetworking: accelerated.value,
    networkSource: accelerated.source,
    tempDiskGiB: temp.value,
    tempSource: temp.source,
    maxDataDisks: io.dataDisks,
    premiumStorage: premium,
    iops: io.iops,
    throughputMiBps: io.throughputMiBps,
    ioSource: "derived",
    computeClass,
    seriesTag: seriesTag(decoded, computeClass),
    computeNote: computeNote(decoded, computeClass),
    advertisedVcpus: decoded.advertisedVcpus,
    constrainedVcpus: decoded.constrained,
    decode: decoded,
  };
}

export function searchSpecs(query: string, limit = 40): VmSpec[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return POPULAR.slice(0, limit);
  return rankSpecs(query, limit);
}

export function matchSpecs(query: string, limit = 6): VmSpec[] {
  const needle = query.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (needle.length < 2) return [];
  return rankSpecs(query, limit);
}

function rankSpecs(query: string, limit: number): VmSpec[] {
  const needle = query.trim().toLowerCase();
  const compactNeedle = needle.replace(/[^a-z0-9]/g, "");
  const predicate = classMatches(compactNeedle);
  const direct = canonicalSpec(query);
  const ranked = ALL_SPECS.map((spec) => ({ spec, score: scoreSku(spec.sku, compactNeedle) }))
    .filter((row) => row.score < 9 || (predicate ? predicate(row.spec) : false) || noteHit(row.spec, needle))
    .sort((a, b) => a.score - b.score || a.spec.sku.localeCompare(b.spec.sku));
  const classHits = predicate ? ALL_SPECS.filter(predicate) : [];
  const merged = [...(direct ? [direct] : []), ...classHits, ...ranked.map((row) => row.spec)];
  const seen = new Set<string>();
  const unique: VmSpec[] = [];
  for (const spec of merged) {
    if (seen.has(spec.sku)) continue;
    seen.add(spec.sku);
    unique.push(spec);
    if (unique.length >= limit) break;
  }
  return unique;
}

function noteHit(spec: VmSpec, needle: string): boolean {
  return spec.computeNote.toLowerCase().includes(needle) || spec.seriesTag.toLowerCase().includes(needle);
}

function classMatches(compact: string): ((spec: VmSpec) => boolean) | null {
  if (["burstable", "burst", "cpucredit", "cpucredits", "bseries"].includes(compact)) return (spec) => spec.computeClass === "burstable";
  if (compact === "bsv2") return (spec) => spec.seriesTag === "Bsv2";
  if (compact === "basv2") return (spec) => spec.seriesTag === "Basv2";
  if (compact === "bpsv2") return (spec) => spec.seriesTag === "Bpsv2";
  if (compact === "sharedcore" || compact === "av2") return (spec) => spec.computeClass === "shared";
  if (compact === "shared") return (spec) => spec.computeClass === "shared" || spec.computeClass === "burstable";
  if (compact === "constrained" || compact === "constrainedvcpu") return (spec) => spec.computeClass === "constrained";
  return null;
}

function canonicalSpec(query: string): VmSpec | null {
  const cleaned = query.trim().replace(/\s+/g, "_");
  if (cleaned.length < 2) return null;
  const withTier = /^(basic|standard)_/i.test(cleaned)
    ? cleaned.replace(/^basic_/i, "Basic_").replace(/^standard_/i, "Standard_")
    : `Standard_${cleaned.replace(/^standard_/i, "")}`;
  const decoded = decodeSku(withTier) ?? decodeSku(cleaned);
  if (!decoded || decoded.vcpus <= 0) return null;
  return getVmSpec(decoded.sku.startsWith("Standard_") || decoded.sku.startsWith("Basic_") ? decoded.sku : withTier);
}

function compactSku(sku: string): string {
  return sku.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function scoreSku(sku: string, needle: string): number {
  const compact = compactSku(sku);
  if (compact === `standard${needle}` || compact === needle) return 0;
  if (compact.endsWith(needle)) return 1;
  if (compact.includes(needle)) return 2;
  return 9;
}

export function similarSpecs(sku: string, limit = 8): VmSpec[] {
  const base = getVmSpec(sku);
  return POPULAR.filter((spec) => spec.sku !== base.sku)
    .map((spec) => ({
      spec,
      score:
        Math.abs(spec.vcpus - base.vcpus) * 3 +
        Math.abs(spec.memoryGiB - base.memoryGiB) / 4 +
        (spec.architecture === base.architecture ? 0 : 0.8) +
        (spec.decode.family === base.decode.family ? 0.4 : 0),
    }))
    .filter((row) => row.spec.vcpus >= base.vcpus * 0.5 && row.spec.vcpus <= base.vcpus * 2)
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((row) => row.spec);
}

export function whyThisVm(spec: VmSpec): string {
  const parts = [
    spec.architecture,
    spec.decode.family === "B" ? "burstable" : spec.decode.familyBlurb.toLowerCase(),
    `${spec.decode.family}-series`,
    spec.tempDiskGiB > 0 ? "local temp disk" : "no temp disk",
    spec.decode.version ? `gen v${spec.decode.version}` : "",
  ];
  return parts.filter(Boolean).join(", ");
}

function roundMemory(value: number): number {
  if (value < 2) return Math.round(value * 10) / 10;
  return Math.round(value * 10) / 10;
}

function tempDisk(decoded: SkuDecode): { value: number; source: SpecSource } {
  if (decoded.featureLetters.includes("d")) {
    return { value: Math.round(75 * (decoded.vcpus / 2)), source: "derived" };
  }
  if (decoded.family === "A" && decoded.version === 2) {
    return { value: 10 * decoded.advertisedVcpus, source: "catalog" };
  }
  if (decoded.family === "F" && decoded.version === 2) {
    return { value: 8 * decoded.vcpus, source: "derived" };
  }
  if (decoded.family === "B" && !decoded.featureLetters.includes("p")) {
    return { value: Math.max(4, decoded.vcpus * 4), source: "derived" };
  }
  return { value: 0, source: "derived" };
}

function hyperv(decoded: SkuDecode): string {
  if (decoded.family === "A" && (decoded.version ?? 0) <= 2) return "V1 and V2";
  if ((decoded.version ?? 5) >= 4) return "V2";
  return "V1 and V2";
}

function acceleratedNetworking(decoded: SkuDecode): { value: boolean | null; source: SpecSource } {
  if (decoded.family === "A") return { value: false, source: "catalog" };
  if (["D", "E", "F", "L", "M", "FX"].includes(decoded.family)) {
    return { value: decoded.vcpus >= 2, source: "derived" };
  }
  if (decoded.family.startsWith("N") || decoded.family.startsWith("H")) return { value: true, source: "derived" };
  if (decoded.family === "B") return { value: decoded.vcpus >= 2, source: "derived" };
  return { value: null, source: "derived" };
}

export function computeDetail(spec: VmSpec): string {
  if (spec.computeClass === "burstable") {
    return `${spec.seriesTag} earns CPU credits while the machine is quiet and spends them when it is busy. An empty credit bucket holds the processor at its baseline. D, E, F, M, and NC sizes are dedicated cores and do not use that bucket.`;
  }
  if (spec.computeClass === "shared") {
    return `${spec.seriesTag} is the entry family Microsoft publishes for development and test. Meridian lists it with the shared-core sizes so it is not treated as a dedicated D, E, F, M, or NC core.`;
  }
  if (spec.computeClass === "constrained") {
    return `This size keeps the memory and disk profile of the ${spec.advertisedVcpus} vCPU name and runs ${spec.vcpus} active vCPUs. License the active count. Read the parent size from the name.`;
  }
  return "Dedicated vCPU for the life of the allocation. This size does not use a B-series CPU credit bucket.";
}

function classOf(decoded: SkuDecode): ComputeClass {
  if (decoded.constrained != null) return "constrained";
  if (decoded.family === "B") return "burstable";
  if (decoded.family === "A") return "shared";
  return "dedicated";
}

function seriesTag(decoded: SkuDecode, computeClass: ComputeClass): string {
  if (computeClass === "constrained") return "Constrained vCPU";
  if (decoded.family === "B" && decoded.version === 2 && decoded.architecture === "AMD x64") return "Basv2";
  if (decoded.family === "B" && decoded.version === 2 && decoded.architecture === "Arm64") return "Bpsv2";
  if (decoded.family === "B" && decoded.version === 2) return "Bsv2";
  if (decoded.family === "B") return "B-series";
  if (decoded.family === "A" && decoded.version === 2) return "Av2";
  if (decoded.family === "A") return "A-series";
  return decoded.familyLabel;
}

function computeNote(decoded: SkuDecode, computeClass: ComputeClass): string {
  const tag = seriesTag(decoded, computeClass);
  if (computeClass === "burstable") return `${tag} · Burstable, CPU credits`;
  if (computeClass === "shared") return `${tag} · Shared-core entry size`;
  if (computeClass === "constrained") {
    return `${tag} · ${decoded.vcpus} active of ${decoded.advertisedVcpus} vCPUs`;
  }
  return `Dedicated vCPU · ${decoded.familyLabel}`;
}

function fallbackDecode(sku: string): SkuDecode {
  return {
    sku,
    tier: "Unknown",
    family: "D",
    familyLabel: "Virtual machine",
    familyBlurb: "Size published by Azure",
    version: null,
    accelerator: null,
    advertisedVcpus: 0,
    vcpus: 0,
    constrained: null,
    featureLetters: "",
    features: [],
    architecture: "Intel x64",
    chips: [{ token: sku, meaning: "SKU name as published by Azure" }],
  };
}

function buildPopular(): VmSpec[] {
  const names = new Set<string>();
  const add = (name: string) => names.add(name);
  for (const size of [1, 2, 4, 8]) add(`Standard_A${size}_v2`);
  for (const size of [2, 4, 8]) add(`Standard_A${size}m_v2`);
  ["Standard_B1s", "Standard_B1ls", "Standard_B1ms", "Standard_B2s", "Standard_B2ms", "Standard_B4ms", "Standard_B8ms", "Standard_B12ms", "Standard_B16ms", "Standard_B20ms"].forEach(add);
  for (const size of [2, 4, 8, 16, 32]) {
    add(`Standard_B${size}s_v2`);
    add(`Standard_B${size}ts_v2`);
    add(`Standard_B${size}as_v2`);
    add(`Standard_B${size}ats_v2`);
    add(`Standard_B${size}ps_v2`);
    add(`Standard_B${size}pts_v2`);
    add(`Standard_B${size}pls_v2`);
  }
  for (const name of [
    "Standard_E4-2s_v5",
    "Standard_E4-2ds_v5",
    "Standard_E8-2s_v5",
    "Standard_E8-4s_v5",
    "Standard_E8-2ds_v5",
    "Standard_E8-4ds_v5",
    "Standard_E16-4s_v5",
    "Standard_E16-8s_v5",
    "Standard_E32-8s_v5",
    "Standard_E32-16s_v5",
    "Standard_D8-2s_v5",
    "Standard_D8-4s_v5",
    "Standard_D16-4s_v5",
    "Standard_D16-8s_v5",
  ]) add(name);
  for (const size of [2, 4, 8, 16, 32, 48, 64, 96]) {
    add(`Standard_D${size}s_v5`);
    add(`Standard_D${size}as_v5`);
    add(`Standard_D${size}ps_v5`);
    add(`Standard_E${size}s_v5`);
  }
  for (const size of [2, 4, 8, 16, 32, 48, 64]) {
    add(`Standard_D${size}ds_v5`);
    add(`Standard_E${size}ds_v5`);
    add(`Standard_E${size}as_v5`);
  }
  for (const size of [2, 4, 8, 16, 32, 48, 72]) add(`Standard_F${size}s_v2`);
  for (const size of [8, 16, 32, 48, 80]) add(`Standard_L${size}s_v3`);
  ["Standard_M8ms", "Standard_M16ms", "Standard_M32ms", "Standard_M64ms", "Standard_M128ms"].forEach(add);
  ["Standard_NC4as_T4_v3", "Standard_NC8as_T4_v3", "Standard_NC16as_T4_v3", "Standard_NC64as_T4_v3"].forEach(add);
  return [...names].map((name) => getVmSpec(name)).filter((spec) => spec.vcpus > 0);
}

function buildAll(): VmSpec[] {
  const seen = new Set(POPULAR.map((spec) => spec.sku.toLowerCase()));
  const names = [...Object.keys(MICROSOFT.skus), ...PRICED_SKUS.skus].filter((name) => {
    const key = name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const extra = names.map((name) => getVmSpec(name)).filter((spec) => spec.vcpus > 0);
  return [...POPULAR, ...extra];
}

const PRICED_NAMES = new Set(PRICED_SKUS.skus);

/** Every VM size Meridian knows, sorted by name, including sizes whose shape the name decoder cannot read. */
export function everySku(extra: readonly string[] = []): { sku: string; spec: VmSpec | null }[] {
  const known = new Map(ALL_SPECS.map((spec) => [spec.sku.toLowerCase(), spec]));
  const names = new Set([...ALL_SPECS.map((spec) => spec.sku), ...PRICED_NAMES, ...extra]);
  return [...names]
    .map((sku) => {
      const found = known.get(sku.toLowerCase());
      if (found) return { sku, spec: found };
      const decoded = getVmSpec(sku);
      return { sku, spec: decoded.vcpus > 0 ? decoded : null };
    })
    .sort((a, b) => a.sku.localeCompare(b.sku, "en", { numeric: true }));
}

/** Every VM size Meridian knows, sorted by name: the published price list plus Microsoft's SKU list. */
export function allSpecs(): VmSpec[] {
  return [...ALL_SPECS].sort((a, b) => a.sku.localeCompare(b.sku, "en", { numeric: true }));
}
