import { describe, expect, it } from "vitest";
// @ts-expect-error: plain ESM script without type declarations
import { collapseSkus, SPEC_FIELDS } from "../../../scripts/sync-vm-skus.mjs";
import { getVmSpec, withMicrosoft, type MicrosoftSpec } from "./specs";

const cap = (name: string, value: string) => ({ name, value });
const d4 = (location: string, zones: string[], restricted = false) => ({
  resourceType: "virtualMachines",
  name: "Standard_D4s_v5",
  family: "standardDSv5Family",
  locationInfo: [{ location, zones }],
  restrictions: restricted ? [{ type: "Location", values: [location], reasonCode: "NotAvailableForSubscription" }] : [],
  capabilities: [
    cap("vCPUs", "4"), cap("vCPUsAvailable", "4"), cap("MemoryGB", "16"), cap("ACUs", "195"),
    cap("MaxDataDiskCount", "8"), cap("MaxNetworkInterfaces", "2"), cap("PremiumIO", "True"),
    cap("AcceleratedNetworkingEnabled", "True"), cap("RdmaEnabled", "False"), cap("CpuArchitectureType", "x64"),
    cap("HyperVGenerations", "V1,V2"), cap("MaxResourceVolumeMB", "0"), cap("UncachedDiskIOPS", "6400"),
    cap("UncachedDiskBytesPerSecond", "152043520"), cap("LowPriorityCapable", "True"), cap("CapacityReservationSupported", "True"),
  ],
});

describe("Resource SKUs snapshot", () => {
  it("collapses per-location rows into one record per size, skipping restricted regions and non-VM rows", () => {
    const result = collapseSkus([
      d4("canadacentral", ["1", "2", "3"]),
      d4("eastus", ["2", "1"]),
      d4("westindia", [], true),
      { resourceType: "disks", name: "Premium_LRS", capabilities: [] },
      { resourceType: "virtualMachines", name: "Basic_A1", capabilities: [], locationInfo: [{ location: "eastus" }] },
    ]);
    expect(Object.keys(result.specs)).toEqual(["Standard_D4s_v5"]);
    const row = result.specs.Standard_D4s_v5;
    const spec = Object.fromEntries(SPEC_FIELDS.map((field: string, i: number) => [field, row[i]]));
    expect(spec).toMatchObject({ vcpus: 4, memoryGiB: 16, acus: 195, maxDataDisks: 8, premiumIO: true, uncachedIops: 6400, uncachedMBps: 145, tempDiskGiB: 0, capacityReservation: true });
    expect(result.regions).toEqual(["canadacentral", "eastus"]);
    expect(result.offered.Standard_D4s_v5).toEqual([[0, "123"], [1, "12"]]);
  });

  it("overlays Microsoft's figures on the derived estimate and marks them as published", () => {
    const derived = getVmSpec("Standard_E4-2s_v5");
    const ms: MicrosoftSpec = {
      vcpus: 4, vcpusAvailable: 2, memoryGiB: 32, acus: 195, gpus: 0, maxDataDisks: 8, maxNics: 2, premiumIO: true,
      acceleratedNetworking: true, rdma: false, architecture: "x64", hyperVGenerations: "V1,V2", tempDiskGiB: 0,
      uncachedIops: 6400, uncachedMBps: 145, lowPriority: true, capacityReservation: true, family: "standardESv5Family",
    };
    const merged = withMicrosoft(derived, ms);
    expect(merged).toMatchObject({ vcpus: 2, advertisedVcpus: 4, constrainedVcpus: 2, memoryGiB: 32, memorySource: "catalog", iops: 6400, ioSource: "catalog", generation: "V1 and V2", acus: 195 });
    expect(merged.architecture).toBe(derived.architecture);
  });
});
