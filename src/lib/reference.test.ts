import { afterEach, describe, expect, it, vi } from "vitest";
import { REGIONS } from "./azure/regions";
import { getReference } from "./reference";
import { zonesIn } from "./reference-core";

vi.mock("./db", () => ({
  sql: async (query: string) => {
    if (query.includes("from ref_regions")) return [
      { id: "eastus2", name: "East US 2", geography: "North America", featured: true, zone_count: 2 },
      { id: "northcentralus", name: "North Central US", geography: "North America", featured: false, zone_count: 0 },
      { id: "francesouth", name: "France South", geography: "Europe", featured: false, zone_count: 0 },
      { id: "futuretest", name: "Future Test", geography: "Europe", featured: false, zone_count: 1 },
      { id: "global", name: "Global", geography: "Global", featured: false, zone_count: 0 },
    ];
    if (query.includes("from ref_zone_mappings")) return [
      { region: "eastus2", logical_zone: 1, physical_zone: "eastus2-az2" },
      { region: "eastus2", logical_zone: 2, physical_zone: "eastus2-az1" },
    ];
    if (query.includes("from ref_vm_skus")) return [{ sku: "Standard_D2s_v5" }];
    return [];
  },
}));

afterEach(() => vi.unstubAllGlobals());

describe("regional reference data", () => {
  it("fills missing pricing locations while preserving synced region and zone data", async () => {
    vi.stubGlobal("referenceCache", undefined);
    const reference = await getReference();
    expect(reference.from).toBe("database");
    expect(reference.vmSkus).toEqual(["Standard_D2s_v5"]);
    expect(reference.regions.map(r => r.id).sort()).toEqual([...REGIONS.map(r => r.id), "futuretest"].sort());
    expect(reference.regions.find(r => r.id === "francesouth")?.access).toBe("restricted");
    expect(reference.regions.find(r => r.id === "eastus2")?.featured).toBe(true);
    expect(zonesIn(reference, "eastus2")).toEqual({ zones: [1, 2], physical: { "1": "eastus2-az2", "2": "eastus2-az1" } });
    expect(zonesIn(reference, "northcentralus")).toEqual({ zones: [], physical: {} });
    expect(zonesIn(reference, "australiacentral2")).toEqual({ zones: [], physical: {} });
  });
});
