import { describe, expect, it, vi } from "vitest";
// @ts-expect-error: plain ESM script without type declarations
import { collectZones } from "../../../scripts/sync-zones.mjs";
import { regionZones } from "./regions";

describe("availability zone sync", () => {
  it("keeps physical regions with zones and their logical to physical mapping", () => {
    const zones = collectZones([
      { name: "eastus", displayName: "East US", metadata: { regionType: "Physical" }, availabilityZoneMappings: [
        { logicalZone: "2", physicalZone: "eastus-az3" },
        { logicalZone: "1", physicalZone: "eastus-az1" },
        { logicalZone: "3", physicalZone: "eastus-az2" },
      ] },
      { name: "northcentralus", displayName: "North Central US", metadata: { regionType: "Physical" } },
      { name: "unitedstates", displayName: "United States", metadata: { regionType: "Logical" }, availabilityZoneMappings: [{ logicalZone: "1", physicalZone: "x" }] },
    ]);
    expect(Object.keys(zones)).toEqual(["eastus"]);
    expect(zones.eastus.zones).toEqual([1, 2, 3]);
    expect(zones.eastus.physical["2"]).toBe("eastus-az3");
  });

  it("falls back to the built-in list before the first pull", async () => {
    vi.resetModules();
    vi.doMock("./zones.json", () => ({ default: { generatedAt: null, regions: {} } }));
    const { regionZones: beforePull } = await import("./regions");
    expect(beforePull("eastus").zones).toEqual([1, 2, 3]);
    expect(beforePull("eastus2").zones).toEqual([1, 2, 3, 4]);
    expect(beforePull("northcentralus").zones).toEqual([1, 2, 3]);
    expect(beforePull("canadaeast").zones).toEqual([]);
    vi.doUnmock("./zones.json");
  });

  it("uses only the pulled list once there is one", () => {
    const pulled = regionZones("eastus");
    expect(pulled.zones.length).toBeGreaterThan(0);
    expect(Object.keys(pulled.physical).length).toBe(pulled.zones.length);
    expect(regionZones("no-such-region")).toEqual({ zones: [], physical: {} });
  });
});
