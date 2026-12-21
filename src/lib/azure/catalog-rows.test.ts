import { describe, expect, it } from "vitest";
import { catalogRows } from "./catalog-rows";
import type { RetailItem } from "./client";

const item = (meterName: string, retailPrice: number, tierMinimumUnits = 0, skuName = "Standard", unitOfMeasure = "1 GB"): RetailItem =>
  ({
    productName: "Azure Bastion", skuName, meterName, unitOfMeasure, retailPrice, tierMinimumUnits, type: "Consumption",
    currencyCode: "USD", armSkuName: "", armRegionName: "eastus", serviceName: "Azure Bastion", meterId: meterName, skuId: skuName,
  }) as unknown as RetailItem;

describe("catalogRows", () => {
  it("folds a tiered meter into one row with its price ladder, led by the first paid tier", () => {
    const rows = catalogRows([
      item("Standard Data Transfer Out", 0.087, 5),
      item("Standard Data Transfer Out", 0, 0),
      item("Standard Data Transfer Out", 0.05, 153600),
      item("Standard Data Transfer Out", 0.083, 10240),
      item("Standard Data Transfer Out", 0.07, 51200),
      item("Standard Gateway", 0.29, 0, "Standard", "1 Hour"),
    ]);
    expect(rows).toHaveLength(2);
    const egress = rows.find((row) => row.meterName === "Standard Data Transfer Out")!;
    expect(egress.retailPrice).toBe(0.087);
    expect(egress.tiers?.map((tier) => tier.from)).toEqual([0, 5, 10240, 51200, 153600]);
    const gateway = rows.find((row) => row.meterName === "Standard Gateway")!;
    expect(gateway.tiers).toBeUndefined();
    expect(gateway.retailPrice).toBe(0.29);
  });

  it("keeps different SKUs apart and ignores reservations when pay-as-you-go prices exist", () => {
    const reserved = { ...item("Standard Gateway", 1000), type: "Reservation" } as RetailItem;
    const rows = catalogRows([item("Basic Gateway", 0.19, 0, "Basic", "1 Hour"), item("Standard Gateway", 0.29, 0, "Standard", "1 Hour"), reserved]);
    expect(rows.map((row) => row.skuName)).toEqual(["Basic", "Standard"]);
  });

  it("keeps regions, services, currency and ARM size separate even when the meter name is shared", () => {
    const shared = item("Shared", 1);
    const rows = catalogRows([shared, { ...shared, serviceName: "Bandwidth" }, { ...shared, armRegionName: "eastasia" },
      { ...shared, armSkuName: "Standard_D4s_v5" }, { ...shared, currencyCode: "CAD" }]);
    expect(rows).toHaveLength(5);
  });

  it("never presents a Dev/Test-only, incomplete or conflicting ladder as a public list price", () => {
    const dev = { ...item("Dev/Test", 1), type: "DevTestConsumption" };
    expect(catalogRows([dev])).toEqual([]);
    const rows = catalogRows([item("Conflict", 1), item("Missing base", 1, 10), item("Valid", 1),
      item("Valid", 0.8, 20), item("Conflict", 2)], 1);
    expect(rows).toHaveLength(1);
    expect(rows[0].meterName).toBe("Valid");
    expect(rows[0].tiers).toEqual([{ from: 0, price: 1 }, { from: 20, price: 0.8 }]);
  });
});
