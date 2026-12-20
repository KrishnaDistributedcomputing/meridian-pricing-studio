import { describe, expect, it } from "vitest";
import { decodeSku } from "./decode";
import { getVmSpec, similarSpecs } from "./specs";

describe("SKU decoder", () => {
  it("reads an entry-level A-series name", () => {
    const decoded = decodeSku("Standard_A4_v2");
    expect(decoded?.vcpus).toBe(4);
    expect(decoded?.family).toBe("A");
    expect(decoded?.version).toBe(2);
    expect(decoded?.chips.map((chip) => chip.meaning)).toContain("Entry-level VMs for dev/test");
    expect(getVmSpec("Standard_A4_v2").memoryGiB).toBe(8);
  });

  it("reads premium storage, AMD, Arm, temp disk, and constrained cores", () => {
    expect(decodeSku("Standard_D4s_v5")?.featureLetters).toBe("s");
    expect(decodeSku("Standard_D4as_v5")?.architecture).toBe("AMD x64");
    expect(decodeSku("Standard_B4pls_v2")?.architecture).toBe("Arm64");
    expect(decodeSku("Standard_D4ds_v5")?.features.map((feature) => feature.letter)).toEqual(["d", "s"]);
    const constrained = decodeSku("Standard_E4-2s_v5");
    expect(constrained?.advertisedVcpus).toBe(4);
    expect(constrained?.vcpus).toBe(2);
    expect(decodeSku("Standard_NC4as_T4_v3")?.accelerator).toBe("T4");
    expect(decodeSku("Standard_HB120rs_v3")?.family).toBe("HB");
  });

  it("estimates memory from the family and marks catalog overrides", () => {
    const general = getVmSpec("Standard_D4s_v5");
    expect(general.memoryGiB).toBe(16);
    // Microsoft's Resource SKUs snapshot publishes this size, so its figure wins over the estimate.
    expect(general.memorySource).toBe("catalog");
    // A size the snapshot doesn't hold is still estimated from its family: 4 GiB per vCPU for D.
    const unlisted = getVmSpec("Standard_D6s_v5");
    expect(unlisted.memoryGiB).toBe(24);
    expect(unlisted.memorySource).toBe("derived");
    expect(general.tempDiskGiB).toBe(0);
    const local = getVmSpec("Standard_D4ds_v5");
    expect(local.tempDiskGiB).toBe(150);
    const memory = getVmSpec("Standard_A4m_v2");
    expect(memory.memoryGiB).toBe(32);
    const small = getVmSpec("Standard_B1s");
    expect(small.memoryGiB).toBe(1);
    expect(small.memorySource).toBe("catalog");
    expect(small.computeClass).toBe("burstable");
    expect(getVmSpec("Standard_B1ls").memoryGiB).toBe(0.5);
    expect(getVmSpec("Standard_B2s_v2").memoryGiB).toBe(8);
    expect(getVmSpec("Standard_B2s_v2").seriesTag).toBe("Bsv2");
    expect(getVmSpec("Standard_B2as_v2").seriesTag).toBe("Basv2");
    expect(getVmSpec("Standard_B2ps_v2").seriesTag).toBe("Bpsv2");
    expect(getVmSpec("Standard_A2_v2").computeClass).toBe("shared");
    const constrained = getVmSpec("Standard_E4-2s_v5");
    expect(constrained.vcpus).toBe(2);
    expect(constrained.advertisedVcpus).toBe(4);
    expect(constrained.memoryGiB).toBe(32);
    expect(constrained.computeClass).toBe("constrained");
    expect(getVmSpec("Standard_D4s_v5").computeClass).toBe("dedicated");
  });

  it("finds nearby sizes across families", () => {
    const nearby = similarSpecs("Standard_A4_v2", 6).map((spec) => spec.sku);
    expect(nearby).not.toContain("Standard_A4_v2");
    expect(nearby.length).toBeGreaterThan(0);
  });
});
