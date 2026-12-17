import { diskGib, DISK_SERIES_LABEL, type DiskSeries } from "./disks";
import { regionLabel } from "./azure/regions";
import { MODEL_LABEL, type PricingModel } from "./pricing/types";
import { getVmSpec } from "./vm/specs";

export function describeVm(input: {
  quantity: number;
  sku: string;
  model: PricingModel;
  os: string;
  region: string;
  disks: { count: number; size: string }[];
  egress?: { mode: string; gb: number; destination?: string };
}): string {
  const spec = getVmSpec(input.sku);
  const cpu = spec.vcpus > 0 ? `${spec.vcpus} vCPUs` : "vCPU size from Azure";
  const memory = spec.vcpus > 0 ? `${trim(spec.memoryGiB)} GB RAM` : "memory from the size name";
  const short = input.sku.replace(/^Standard_/, "").replace(/_/g, " ");
  const disks = input.disks
    .filter((disk) => disk.count > 0)
    .map((disk) => `${disk.count} managed disks – ${disk.size}`)
    .join(", ");
  const egress =
    input.egress && input.egress.gb > 0
      ? `${input.egress.mode === "inter-region" ? "Inter Region transfer" : "Outbound data transfer"}, ${trim(input.egress.gb)} GB outbound from ${regionLabel(input.region)}${input.egress.destination ? ` to ${input.egress.destination}` : ""}`
      : "";
  return [`${trim(input.quantity)} ${short} (${cpu}, ${memory}) (${MODEL_LABEL[input.model]}), ${osLabel(input.os)}`, disks, egress]
    .filter(Boolean)
    .join("; ");
}

export function osLabel(os: string): string {
  switch (os) {
    case "windows":
      return "Windows license included";
    case "windows-ahb":
      return "Windows with Hybrid Benefit";
    case "sql":
      return "SQL Server with Hybrid Benefit";
    case "rhel":
      return "Linux with Red Hat";
    case "sles":
      return "Linux with SUSE";
    case "ubuntu-pro":
      return "Ubuntu Pro";
    default:
      return "Linux";
  }
}

export function describeDisk(input: { count: number; series: DiskSeries; size: string; redundancy: string; operations?: number; snapshotGb?: number }): string {
  const gib = diskGib(input.series, input.size);
  const size = gib ? `${input.size} (${gib.toLocaleString("en-US")} GiB)` : input.size;
  const extras = [
    input.operations ? `${input.operations.toLocaleString("en-US")} disk operations / month` : "",
    input.snapshotGb ? `${trim(input.snapshotGb)} GiB snapshots` : "",
  ].filter(Boolean);
  return [`${trim(input.count)} × ${DISK_SERIES_LABEL[input.series]} ${size} ${input.redundancy}`, ...extras].join("; ");
}

function trim(value: number): string {
  if (Number.isInteger(value)) return value.toLocaleString("en-US");
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}
