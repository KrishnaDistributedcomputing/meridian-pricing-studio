import { describe, expect, it } from "vitest";
import { matchSpecs, microsoftSpec, searchSpecs, similarSpecs, getVmSpec, SHARED_SIZE_EXAMPLES } from "./specs";

describe("getVmSpec", () => {
  it("derives cores and memory from general purpose, memory and compute optimised names", () => {
    expect(getVmSpec("Standard_D4s_v5")).toMatchObject({ vcpus: 4, memoryGiB: 16, computeClass: "dedicated", premiumStorage: true, gpus: 0 });
    expect(getVmSpec("Standard_E8s_v5")).toMatchObject({ vcpus: 8, memoryGiB: 64 });
    expect(getVmSpec("Standard_F4s_v2")).toMatchObject({ vcpus: 4, memoryGiB: 8 });
  });

  it("reports constrained-core sizes with their active and advertised cores", () => {
    expect(getVmSpec("Standard_E4-2s_v5")).toMatchObject({
      vcpus: 2,
      advertisedVcpus: 4,
      constrainedVcpus: 2,
      memoryGiB: 32,
      computeClass: "constrained",
    });
  });

  it("marks B-series as burstable with catalog memory", () => {
    expect(getVmSpec("Standard_B2s")).toMatchObject({ vcpus: 2, memoryGiB: 4, memorySource: "catalog", computeClass: "burstable" });
  });

  it("counts GPUs and reads the AMD letter on GPU sizes", () => {
    const spec = getVmSpec("Standard_NC24ads_A100_v4");
    expect(spec.vcpus).toBe(24);
    expect(spec.gpus).toBeGreaterThanOrEqual(1);
    expect(spec.architecture).toBe("AMD x64");
  });

  it("knows every shared size it advertises", () => {
    for (const sku of SHARED_SIZE_EXAMPLES) expect(getVmSpec(sku).vcpus).toBeGreaterThan(0);
  });
});

describe("microsoftSpec", () => {
  it("returns null for a size the snapshot does not hold", () => {
    expect(microsoftSpec("Standard_Nope_v9")).toBeNull();
  });
});

describe("search", () => {
  it("returns the popular list for an empty query, capped by limit", () => {
    expect(searchSpecs("", 5)).toHaveLength(5);
    expect(searchSpecs("").length).toBeLessThanOrEqual(40);
  });

  it("needs at least two characters to match, and ranks an exact name first", () => {
    expect(matchSpecs("d")).toEqual([]);
    expect(matchSpecs("D4s_v5")[0]?.sku).toBe("Standard_D4s_v5");
  });

  it("suggests similar sizes without the size itself, within half to double its cores", () => {
    const similar = similarSpecs("Standard_D4s_v5");
    expect(similar.length).toBeGreaterThan(0);
    expect(similar.map((spec) => spec.sku)).not.toContain("Standard_D4s_v5");
    for (const spec of similar) {
      expect(spec.vcpus).toBeGreaterThanOrEqual(2);
      expect(spec.vcpus).toBeLessThanOrEqual(8);
    }
  });
});
