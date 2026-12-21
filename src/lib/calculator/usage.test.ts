import { describe, expect, it } from "vitest";
import type { RetailItem } from "../azure/client";
import { newDraft, SERVICES } from "../calculator-builder";
import { RateError, type Lookup } from "./types";
import { usageRates } from "./usage";
import { poolUsage } from "./comparison";

function line(id: string, values: Record<string, string> = {}, quantity = 1) {
  const draft = newDraft(SERVICES.find((s) => s.id === id)!, "canadacentral");
  Object.assign(draft.values, values);
  draft.quantity = String(quantity);
  return draft;
}

function meter(meterName: string, retailPrice: number, unitOfMeasure = "1 GB", tierMinimumUnits = 0): RetailItem {
  return {
    meterName, meterId: meterName, unitOfMeasure, tierMinimumUnits, retailPrice, unitPrice: retailPrice,
    serviceName: "Bandwidth", productName: "Rtn Preference: MGN", skuName: "Standard", type: "Consumption",
    currencyCode: "USD", armRegionName: "canadacentral", serviceFamily: "Networking", location: "Canada Central",
  };
}

describe("calculator usage rates", () => {
  it("matches the requested SKU on shared Azure blob operation meters", async () => {
    const read = meter("Hot Read Operations", 0.0044, "10K");
    const write = meter("Hot GRS Write Operations", 0.11, "10K");
    const parts = await usageRates(line("blob", { sku: "Standard_RAGRS", reads: "20000", writes: "10000" }), async () => [
      meter("Hot RA-GRS Data Stored", 0.05, "1 GB/Month"),
      { ...read, skuName: "Hot LRS", retailPrice: 1 }, { ...read, skuName: "Hot RA-GRS" },
      { ...write, skuName: "Hot GRS" }, { ...write, skuName: "Hot RA-GRS" },
    ]);
    expect(parts.map((part) => part.payg)).toEqual([50, 0.0088, 0.11]);
  });

  it("shares the Log Analytics ingestion allowance across lines without changing retention", async () => {
    const rows = [meter("Analytics Logs Data Ingestion", 0), meter("Analytics Logs Data Ingestion", 2, "1 GB", 5),
      meter("Analytics Logs Data Retention", 0.1, "1 GB/Month")];
    const parts = await usageRates(line("monitor", { daily: "1", days: "4", retention: "61" }),
      async () => rows.map((r) => ({ ...r, serviceName: "Log Analytics" })));
    const state = { quote: { parts, currency: "USD", fetchedAt: "", source: "live" as const } };
    expect(poolUsage([state, state]).map((s) => s.quote?.parts.map((p) => p.payg))).toEqual([[3, 0.4], [3, 0.4]]);
  });

  it("uses the requested blob redundancy, per-account capacity tiers and published operation packs", async () => {
    const lookup: Lookup = async (service, filters) => {
      expect([service, filters]).toEqual(["Storage", { productName: "General Block Blob v2" }]);
      return [
        meter("Hot LRS Data Stored", 5, "1 GB/Month"),
        meter("Hot RA-GRS Data Stored", 0.01, "1 GB/Month", 500),
        meter("Hot RA-GRS Data Stored", 0.02, "1 GB/Month"),
        meter("Hot Read Operations", 0.1, "10K"),
        meter("Hot RA-GRS Write Operations", 0.5, "10K"),
        meter("Hot LRS Write Operations", 1, "10K"),
      ];
    };
    const parts = await usageRates(line("blob", { sku: "Standard_RAGRS", reads: "5000", writes: "20000" }, 2), lookup);
    expect(parts.map((part) => part.payg)).toEqual([30, 0.1, 2]);
  });

  it("requires operation rates for nonzero usage and rejects wrong billing units", async () => {
    const rows = [meter("Hot LRS Data Stored", 0.02, "1 GB/Month")];
    await expect(usageRates(line("blob"), async () => rows)).resolves.toMatchObject([{ payg: 20 }]);
    const input = line("blob", { reads: "100" });
    await expect(usageRates(input, async () => rows)).rejects.toThrow(/Read Operations/);
    rows.push(meter("Hot Read Operations", 3, "1 GB"));
    await expect(usageRates(input, async () => rows)).rejects.toThrow(/billing unit/);
  });

  it("pools egress paths across free and paid tiers without counting dev/test or reservations", async () => {
    const name = "Standard Data Transfer Out";
    const lookup: Lookup = async (service, filters) => {
      expect([service, filters]).toEqual(["Bandwidth", { productName: "Rtn Preference: MGN", meterName: name }]);
      return [
        meter(name, 0.1, "1 GB", 100), meter(name, 0), meter(name, 0.05, "1 GB", 150),
        { ...meter(name, 10), type: "Reservation" }, { ...meter(name, 2), type: "DevTestConsumption" },
      ];
    };
    expect((await usageRates(line("network"), lookup))[0].payg).toBe(0);
    expect((await usageRates(line("network", {}, 2), lookup))[0].payg).toBe(7.5);
  });

  it.each([
    ["Canada East", "Standard Inter-Region Data Transfer", undefined],
    ["West Europe", "Inter Continent Data Transfer Out - NAM or EU To Any", "Intercontinental"],
  ])("chooses an outbound meter from Canada Central to %s", async (destination, name, scope) => {
    const input = line("network", { sku: "Inter-region transfer", destination });
    const [part] = await usageRates(input, async (service, filters, area) => {
      expect([service, filters?.meterName, area]).toEqual(["Bandwidth", name, scope]);
      return [meter(name, 0.1)];
    });
    expect(part.payg).toBe(10);
  });

  it("separates log ingestion and steady-state retention beyond 31 included days", async () => {
    const lookup: Lookup = async () => [
      meter("Analytics Logs Data Ingestion", 2, "1 GB", 5), meter("Analytics Logs Data Ingestion", 0),
      meter("Analytics Logs Data Retention", 0.1, "1 GB/Month"), meter("Basic Logs Data Ingestion", 1),
    ];
    expect((await usageRates(line("monitor"), lookup)).map((part) => part.payg)).toEqual([290]);
    const parts = await usageRates(line("monitor", { retention: "61" }, 2), lookup);
    expect(parts.map((part) => part.payg)).toEqual([590, 30]);
  });

  it("keeps catalog usage in billing units, requiring an exact SKU and unit", async () => {
    const draft = line("catalog", {
      service: "Key Vault", sku: "Standard", product: "Key Vault", meter: "Operations", unit: "10K", usage: "1.25",
    }, 2);
    const lookup: Lookup = async (service, filters) => {
      expect([service, filters]).toEqual(["Key Vault", { productName: "Key Vault", meterName: "Operations" }]);
      return [meter("Operations", 1, "10K"), meter("Operations", 2, "1K"), { ...meter("Operations", 3, "10K"), skuName: "Premium" }];
    };
    expect((await usageRates(draft, lookup))[0].payg).toBe(2.5);
    draft.values.sku = "Other";
    await expect(usageRates(draft, lookup)).rejects.toThrow(RateError);
  });

  it("refuses incomplete, conflicting or malformed tier data instead of returning zero", async () => {
    const row = meter("Standard Data Transfer Out", 0.1);
    for (const items of [
      [], [{ ...row, tierMinimumUnits: 10 }], [row, { ...row, retailPrice: 3 }],
      [row, { ...row, meterId: "second meter" }], [{ ...row, retailPrice: -1 }],
    ]) {
      await expect(usageRates(line("network"), async () => items)).rejects.toThrow(RateError);
    }
  });
});
