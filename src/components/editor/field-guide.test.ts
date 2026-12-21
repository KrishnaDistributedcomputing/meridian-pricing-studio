import { describe, expect, it, vi } from "vitest";
import { costLine } from "@/lib/pricing/engine";
import { withLogicalQuantity } from "@/lib/pricing/workload";
import { aksPoolDraft, diskChoices, lineGuide, redisSizes, sqlSizes } from "./field-guide";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/azure/client", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/azure/client")>(),
  queryPrices: async () => {
    // East US retail fixtures for the default Linux pool, one control plane and one P20 per VM.
    const vm = {
      serviceName: "Virtual Machines", serviceFamily: "Compute", productName: "Virtual Machines Dsv5 Series",
      skuName: "Standard_D4s_v5", armSkuName: "Standard_D4s_v5", meterName: "D4s v5", meterId: "vm",
      armRegionName: "eastus", currencyCode: "USD", tierMinimumUnits: 0, type: "Consumption",
      unitOfMeasure: "1 Hour", retailPrice: 0.192,
    };
    return {
      source: "live", items: [
        vm,
        { ...vm, type: "Reservation", reservationTerm: "3 Years", retailPrice: 1993 },
        { ...vm, serviceName: "Storage", productName: "Premium SSD Managed Disks", skuName: "P20 LRS",
          meterName: "P20 LRS Disk", meterId: "disk", unitOfMeasure: "1/Month", retailPrice: 73.22 },
        { ...vm, serviceName: "Azure Kubernetes Service", productName: "Azure Kubernetes Service",
          skuName: "Standard", meterName: "Standard Uptime SLA", meterId: "cluster", retailPrice: 0.10 },
      ],
    };
  },
}));

describe("what-if sheet presets", () => {
  it("matches size choices to the relevant product family", () => {
    expect(diskChoices(["premium", "standard-ssd"])).toContainEqual({ value: "P20", label: "P20 · 512 GiB" });
    expect(redisSizes["Flash Optimized"]).not.toContain("B20");
    expect(redisSizes.Balanced).toContain("B20");
    expect(sqlSizes).toContain("4 vCore Zone Redundancy");
  });
  it("keeps one OS disk per AKS node as users resize a new pool and preserves fixed legacy counts", async () => {
    const { quoteDrafts } = await import("@/lib/azure/resolve");
    const draft = aksPoolDraft({ role: "Workers", region: "eastus", sku: "Standard_D4s_v5",
      nodes: 3, tier: "standard", fee: true, disk: "P20" });
    const { lines: [fresh, fixed] } = await quoteDrafts([
      draft, { ...draft, osDisk: { ...draft.osDisk, count: 3 } },
    ], "USD");
    const terms = { eaDiscountPct: 0, hybridBenefit: false, devTest: false };
    expect(lineGuide(fresh, false).presets).toContain(6);
    expect(costLine(fresh, terms).monthly).toBeCloseTo(3 * (1993 / 36 + 73.22) + 730 * 0.10);
    expect(costLine(withLogicalQuantity(fresh, 6), terms).monthly).toBeCloseTo(6 * (1993 / 36 + 73.22) + 730 * 0.10);
    expect(costLine(withLogicalQuantity(fixed, 6), terms).monthly).toBeCloseTo(6 * 1993 / 36 + 3 * 73.22 + 730 * 0.10);
  });
});
