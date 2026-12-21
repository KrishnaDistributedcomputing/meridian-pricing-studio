import { afterEach, describe, expect, it, vi } from "vitest";
import * as azure from "./client";
import { vmHourlyRate } from "../vm/market";
import { buildVmView } from "./vm-view";

const base: azure.RetailItem = {
  serviceName: "Virtual Machines", serviceFamily: "Compute", productName: "Virtual Machines Dsv5 Series",
  skuName: "Standard_D4s_v5", armSkuName: "Standard_D4s_v5", meterId: "base", meterName: "D4s v5",
  type: "Consumption", unitOfMeasure: "1 Hour", tierMinimumUnits: 0, currencyCode: "USD",
  armRegionName: "canadacentral", location: "Canada Central", retailPrice: 0.214, unitPrice: 0.214,
};
const response = (items: azure.RetailItem[]) => ({ items, source: "cache" as const, fetchedAt: "2026-01-01" });

describe("VM retail view", () => {
  afterEach(() => vi.restoreAllMocks());

  it("uses the requested market, accounts for Windows software and ignores mismatched alternatives", async () => {
    vi.spyOn(azure, "queryPrices").mockImplementation(async ({ filter }) => {
      if (!filter?.includes("armRegionName")) return response([
        { ...base, savingsPlan: [{ term: "1 Year", unitPrice: 0.1456484, retailPrice: 0.1456484 }] },
        { ...base, type: "Reservation", reservationTerm: "1 Year", retailPrice: 1157 },
        { ...base, productName: base.productName + " Windows", retailPrice: 0.398 },
        { ...base, armRegionName: "eastus", location: "East US", retailPrice: 0.192 },
        { ...base, currencyCode: "CAD", retailPrice: 0.325 },
        { ...base, unitOfMeasure: "1 Day", retailPrice: 30 },
        { ...base, armSkuName: "Standard_D8s_v5", retailPrice: 0.43 },
      ]);
      const alt = { ...base, armSkuName: /armSkuName eq '([^']+)'/.exec(filter)?.[1] };
      return response([
        { ...alt, armRegionName: "eastus", retailPrice: 0.1 },
        { ...alt, meterName: "D4s v5 Spot", retailPrice: 0.02 },
        { ...alt, type: "DevTestConsumption", retailPrice: 0.05 },
        { ...alt, retailPrice: 0.2 },
      ]);
    });
    const view = await buildVmView("Standard_D4s_v5", "USD", "canadacentral");
    expect(view.stats.regionCount).toBe(2);
    expect(view.stats.median).toBeCloseTo(0.203);
    expect(view.focus?.linux.payg).toBe(0.214);
    const windows = view.focus!.windows;
    expect(vmHourlyRate(windows, "standard", "payg")).toBe(0.398);
    expect(vmHourlyRate(windows, "standard", "ri-1")).toBeCloseTo(1157 / 8760 + 0.184);
    expect(vmHourlyRate(windows, "standard", "sp-1")).toBeCloseTo(0.1456484 + 0.184);
    expect(vmHourlyRate(windows, "standard", "sp-3")).toBeNull();
    expect(view.alternatives.length).toBeGreaterThan(0);
    expect(view.alternatives.every((row) => row.linuxHourly === 0.2 && row.windowsHourly === null)).toBe(true);
  });

  it("leaves ambiguous base rates and invalid plan rows unavailable", async () => {
    vi.spyOn(azure, "queryPrices").mockResolvedValue(response([
      base, { ...base, retailPrice: 1 },
      { ...base, armRegionName: "eastus", savingsPlan: [{ term: "1 Year", unitPrice: -1, retailPrice: -1 }] },
    ]));
    const view = await buildVmView("Standard_D4s_v5", "USD", "canadacentral");
    expect(view.focus?.linux.payg).toBeUndefined();
    expect(view.stats.median).toBe(0.214);
    expect(view.regions[0].linux.sp1).toBeUndefined();
    expect(view.cheaper).toBeNull();
  });
});
