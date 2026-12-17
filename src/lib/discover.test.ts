import { describe, expect, it } from "vitest";
import { discover } from "./discover";
import { matchSpecs } from "./vm/specs";

describe("catalog search", () => {
  it("finds sizes, services, and regions from plain language", () => {
    expect(discover("D4s v5").vms[0]?.sku).toBe("Standard_D4s_v5");
    expect(discover("E16s v5").vms.some((vm) => vm.sku === "Standard_E16s_v5")).toBe(true);
    expect(discover("A4 v2").vms.some((vm) => vm.sku === "Standard_A4_v2")).toBe(true);
    expect(discover("AKS").services.some((service) => service.id === "aks")).toBe(true);
    expect(discover("Managed Disks").services.some((service) => service.id === "disks")).toBe(true);
    expect(discover("OpenAI").services.some((service) => service.id === "openai")).toBe(true);
    expect(discover("Canada Central").regions[0]?.id).toBe("canadacentral");
    expect(discover("d").vms).toHaveLength(0);
  });

  it("includes shared, burstable, and constrained sizes by name and by class", () => {
    for (const sku of ["Standard_B1s", "Standard_B1ls", "Standard_B1ms", "Standard_B2s", "Standard_B2ms", "Standard_B4ms", "Standard_B8ms"]) {
      expect(matchSpecs(sku.replace("Standard_", "")).some((spec) => spec.sku === sku)).toBe(true);
    }
    expect(matchSpecs("burstable").every((spec) => spec.computeClass === "burstable")).toBe(true);
    expect(matchSpecs("burstable").some((spec) => spec.sku === "Standard_B1ls")).toBe(true);
    expect(matchSpecs("Bsv2").some((spec) => spec.sku === "Standard_B2s_v2")).toBe(true);
    expect(matchSpecs("Basv2").some((spec) => spec.sku === "Standard_B2as_v2")).toBe(true);
    expect(matchSpecs("Bpsv2").some((spec) => spec.sku === "Standard_B2ps_v2")).toBe(true);
    expect(matchSpecs("Av2").some((spec) => spec.sku === "Standard_A2_v2")).toBe(true);
    expect(matchSpecs("E4-2s v5")[0]?.sku).toBe("Standard_E4-2s_v5");
    expect(discover("B1ls").vms[0]?.detail).toContain("CPU credits");
    expect(discover("E4-2s").vms[0]?.detail).toContain("Constrained");
  });
});
