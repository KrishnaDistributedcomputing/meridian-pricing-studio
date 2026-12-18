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
});
