export type SkuFeature = { letter: string; label: string };
export type SkuChip = { token: string; meaning: string };

export type SkuDecode = {
  sku: string;
  tier: "Basic" | "Standard" | "Unknown";
  family: string;
  familyLabel: string;
  familyBlurb: string;
  version: number | null;
  accelerator: string | null;
  advertisedVcpus: number;
  vcpus: number;
  constrained: number | null;
  featureLetters: string;
  features: SkuFeature[];
  architecture: "Intel x64" | "AMD x64" | "Arm64";
  chips: SkuChip[];
};

const FEATURES: Record<string, string> = {
  a: "AMD processor",
  b: "Block storage performance",
  d: "Local temp disk",
  i: "Isolated",
  l: "Low memory",
  m: "Memory-intensive",
  p: "Arm64 processor",
  r: "RDMA",
  s: "Premium Storage",
  t: "Tiny memory",
};

const FAMILIES: Record<string, { label: string; blurb: string }> = {
  A: { label: "A-series", blurb: "Entry-level VMs for dev/test" },
  B: { label: "B-series", blurb: "Burstable VMs" },
  D: { label: "D-series", blurb: "General purpose" },
  DC: { label: "DC-series", blurb: "Confidential computing" },
  E: { label: "E-series", blurb: "Memory optimized" },
  F: { label: "F-series", blurb: "Compute optimized" },
  FX: { label: "FX-series", blurb: "High-frequency compute" },
  G: { label: "G-series", blurb: "Memory and storage optimized" },
  H: { label: "H-series", blurb: "High performance compute" },
  HB: { label: "HB-series", blurb: "HPC, memory bandwidth" },
  HC: { label: "HC-series", blurb: "HPC, dense compute" },
  HX: { label: "HX-series", blurb: "HPC, large memory" },
  L: { label: "L-series", blurb: "Storage optimized" },
  M: { label: "M-series", blurb: "Largest memory VMs" },
  N: { label: "N-series", blurb: "GPU accelerated" },
  NC: { label: "NC-series", blurb: "Compute GPUs" },
  ND: { label: "ND-series", blurb: "Deep learning GPUs" },
  NG: { label: "NG-series", blurb: "GPU accelerated" },
  NP: { label: "NP-series", blurb: "FPGA accelerated" },
  NV: { label: "NV-series", blurb: "Visualization GPUs" },
};

const FAMILY_PREFIXES = ["HB", "HC", "HX", "NV", "NC", "ND", "NG", "NP", "FX", "DC", "D", "E", "F", "B", "A", "L", "M", "G", "H", "N", "C"];

export function decodeSku(input: string): SkuDecode | null {
  const sku = input.trim();
  if (!sku) return null;
  const tierMatch = sku.match(/^(Basic|Standard)_(.+)$/);
  const tier = tierMatch ? (tierMatch[1] as "Basic" | "Standard") : "Unknown";
  let rest = tierMatch ? tierMatch[2] : sku;

  let version: number | null = null;
  const versionMatch = rest.match(/_v(\d+)$/i);
  if (versionMatch) {
    version = Number(versionMatch[1]);
    rest = rest.slice(0, -versionMatch[0].length);
  }

  let accelerator: string | null = null;
  const acceleratorMatch = rest.match(/_([A-Z][A-Za-z0-9]*)$/);
  if (acceleratorMatch) {
    accelerator = acceleratorMatch[1];
    rest = rest.slice(0, -acceleratorMatch[0].length);
  }

  let family = "";
  for (const prefix of FAMILY_PREFIXES) {
    if (rest.startsWith(prefix) && /^\d/.test(rest.slice(prefix.length))) {
      family = prefix;
      rest = rest.slice(prefix.length);
      break;
    }
  }
  if (!family) return null;

  const sizeMatch = rest.match(/^(\d+)(?:-(\d+))?([a-z]*)$/);
  if (!sizeMatch) return null;
  const advertisedVcpus = Number(sizeMatch[1]);
  const constrained = sizeMatch[2] ? Number(sizeMatch[2]) : null;
  const featureLetters = sizeMatch[3] ?? "";
  const features = featureLetters.split("").filter(Boolean).map((letter) => ({
    letter,
    label: FEATURES[letter] ?? `Variant ${letter}`,
  }));
  const architecture: SkuDecode["architecture"] = featureLetters.includes("p")
    ? "Arm64"
    : featureLetters.includes("a")
      ? "AMD x64"
      : "Intel x64";
  const familyInfo = FAMILIES[family] ?? { label: `${family}-series`, blurb: "Azure virtual machine" };
  const chips: SkuChip[] = [];
  if (tier === "Standard") chips.push({ token: "Standard", meaning: "Recommended tier" });
  if (tier === "Basic") chips.push({ token: "Basic", meaning: "Basic tier" });
  chips.push({ token: family, meaning: familyInfo.blurb });
  chips.push({ token: String(advertisedVcpus), meaning: constrained ? `${advertisedVcpus} vCPU size, constrained to ${constrained}` : `${advertisedVcpus} vCPUs` });
  if (constrained) chips.push({ token: String(constrained), meaning: `${constrained} active vCPUs` });
  for (const feature of features) chips.push({ token: feature.letter, meaning: feature.label });
  if (accelerator) chips.push({ token: accelerator, meaning: `${accelerator} accelerator` });
  if (version) chips.push({ token: `v${version}`, meaning: `Generation ${version}` });

  return {
    sku,
    tier,
    family,
    familyLabel: familyInfo.label,
    familyBlurb: familyInfo.blurb,
    version,
    accelerator,
    advertisedVcpus,
    vcpus: constrained ?? advertisedVcpus,
    constrained,
    featureLetters,
    features,
    architecture,
    chips,
  };
}

export function memoryRatio(decoded: SkuDecode): number {
  const letters = decoded.featureLetters;
  if (letters.includes("t")) return decoded.family === "B" ? 0.5 : 1;
  if (letters.includes("l")) return 2;
  if (letters.includes("m") && decoded.family === "A") return 8;
  if (letters.includes("m") && decoded.family === "B") return 4;
  if (letters.includes("m")) return baseMemory(decoded.family) * 2;
  if (decoded.family === "B" && (decoded.version ?? 0) >= 2) return 4;
  if (decoded.family === "B") return 2;
  return baseMemory(decoded.family);
}

function baseMemory(family: string): number {
  switch (family) {
    case "A":
      return 2;
    case "B":
      return 2;
    case "D":
    case "DC":
      return 4;
    case "E":
      return 8;
    case "F":
    case "FX":
      return 2;
    case "L":
      return 8;
    case "M":
      return 28;
    case "G":
      return 7;
    case "H":
    case "HB":
    case "HC":
    case "HX":
      return 8;
    case "N":
    case "NC":
    case "ND":
    case "NV":
    case "NG":
      return 7;
    default:
      return 4;
  }
}

export function ioBand(vcpus: number): { iops: number; throughputMiBps: number; dataDisks: number; nics: number } {
  if (vcpus <= 2) return { iops: 3750, throughputMiBps: 85, dataDisks: 4, nics: 2 };
  if (vcpus <= 4) return { iops: 6400, throughputMiBps: 145, dataDisks: 8, nics: 2 };
  if (vcpus <= 8) return { iops: 12800, throughputMiBps: 290, dataDisks: 16, nics: 4 };
  if (vcpus <= 16) return { iops: 25600, throughputMiBps: 600, dataDisks: 32, nics: 8 };
  if (vcpus <= 32) return { iops: 51200, throughputMiBps: 865, dataDisks: 32, nics: 8 };
  if (vcpus <= 48) return { iops: 76800, throughputMiBps: 1315, dataDisks: 32, nics: 8 };
  return { iops: 80000, throughputMiBps: 1735, dataDisks: 32, nics: 8 };
}
