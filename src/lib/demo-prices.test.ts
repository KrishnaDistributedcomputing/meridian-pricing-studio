import { afterEach, describe, expect, it, vi } from "vitest";
import * as azure from "./azure/client";
import { demoPrices } from "./demo-prices";

type Currency = "USD" | "CAD";
type Row = azure.RetailItem;

// A small cross-section of the two Azure responses. The mock deliberately
// doesn't filter by service or region. The real pricing engines must do that.
const canada = "canadacentral";
const east = "eastus";
const tokens = {
  "GPT 5 Mini Inpt Glbl 1M Tokens": .25,
  "GPT 5 Mini cchd Inpt Glbl 1M Tokens": .025,
  "GPT 5 Mini outpt Glbl 1M Tokens": 2,
  "GPT 5 Mini Batch Inpt Glbl 1M Tokens": .125,
  "GPT 5 Mini Batch Inpt cchd Glbl 1M Tokens": .0125,
  "GPT 5 Mini Batch outpt Glbl 1M Tokens": 1,
};

function basket(currencyCode: Currency) {
  function row(serviceName: string, productName: string, meterName: string, unitOfMeasure: string,
    retailPrice: number, extra: Partial<Row> = {}): Row {
    return {
      currencyCode, serviceName, productName, meterName, unitOfMeasure, retailPrice, unitPrice: retailPrice,
      armRegionName: canada, location: "CA Central", skuName: meterName, type: "Consumption",
      tierMinimumUnits: 0, isPrimaryMeterRegion: true, serviceFamily: serviceName,
      meterId: productName + meterName, ...extra,
    };
  }
  function vm(cores: number, price: number, extra: Partial<Row> = {}) {
    const sku = "Standard_D" + cores + "s_v5";
    return row("Virtual Machines", "Virtual Machines Dsv5 Series", "D" + cores + "s v5", "1 Hour", price,
      { skuName: sku, armSkuName: sku, ...extra });
  }
  const usd = currencyCode === "USD";
  const common = [
    vm(2, usd ? .096 : .137424, { armRegionName: east, location: "US East" }),
    row("Storage", "Premium SSD Managed Disks", "P10 LRS Disk", "1/Month", usd ? 19.712 : 28.217728, { skuName: "P10 LRS" }),
  ];
  const ri = { type: "Reservation", reservationTerm: "1 Year" };
  return usd ? [
    ...common, vm(4, .398, { productName: "Virtual Machines Dsv5 Series Windows" }),
    vm(4, .214), vm(4, 1157, ri), vm(4, 2221, { ...ri, reservationTerm: "3 Years" }),
    row("Microsoft Fabric", "Fabric Capacity", "Compute Pool Capacity Usage CU", "1 Hour", .2),
    row("Microsoft Fabric", "OneLake", "OneLake Storage Hot Data Stored", "1 GB/Month", .025),
    ...Object.entries(tokens).map(([meter, price]) =>
      row("Foundry Models", "Azure OpenAI GPT5", meter, "1M", price, { armRegionName: east, location: "US East" })),
  ] : [
    ...common, vm(8, .612682, { savingsPlan: [{ term: "1 Year", retailPrice: .416991, unitPrice: .416991 }] }),
    vm(8, 3311.0595, ri),
    row("Storage", "Premium Files", "Premium LRS Provisioned", "1 GB/Month", .251944),
  ];
}

function mockRetail() {
  const rows = { USD: basket("USD"), CAD: basket("CAD") };
  const source: Record<Currency, "live" | "cache" | "stale"> = { USD: "live", CAD: "live" };
  const oldest = new Date(Date.now() - 30_000).toISOString();
  const query = vi.spyOn(azure, "queryPrices").mockImplementation(async ({ currency }) => {
    if (currency !== "USD" && currency !== "CAD") throw new Error("Unexpected currency");
    return { items: rows[currency], source: source[currency], fetchedAt: currency === "USD" ? new Date().toISOString() : oldest };
  });
  return { rows, source, oldest, query };
}

describe("combined demo retail lookups", () => {
  afterEach(() => vi.restoreAllMocks());

  it("prices the entire workload with one call per currency through the real meter selectors", async () => {
    const { query, oldest } = mockRetail();
    const result = await demoPrices();
    expect(query.mock.calls.map(([input]) => input.currency).sort()).toEqual(["CAD", "USD"]);
    for (const [{ currency, filter }] of query.mock.calls) {
      const scoped = currency === "USD"
        ? ["Standard_D4s_v5", "Microsoft Fabric", "Foundry Models", ...Object.keys(tokens)]
        : ["Standard_D8s_v5", "Premium LRS Provisioned"];
      for (const value of [canada, east, "Standard_D2s_v5", "P10 LRS Disk", ...scoped]) {
        expect(filter).toContain("'" + value + "'");
      }
    }
    expect(result).toMatchObject({
      hourly: .214, disk: 19.712, reservedMonthly: 1157 / 12,
      aiRegion: east, tokens, source: "live", fetchedAt: oldest,
      fabric: { region: canada, payg: .2, hot: .025 },
      avd: { payg: .612682, disk: 28.217728, files: .251944, savings: .416991, reserved: 3311.0595 / 8760 },
    });
    expect(result.cadPerUsd).toBeCloseTo(.137424 / .096, 10);
  });

  it.each([
    ["USD", "D4s v5"], ["CAD", "P10 LRS Disk"], ["USD", "GPT 5 Mini Batch Inpt Glbl 1M Tokens"],
    ["USD", "OneLake Storage Hot Data Stored"], ["CAD", "D2s v5"],
  ] as const)("refuses a missing %s %s meter even if it exists in another region or currency", async (currency, meter) => {
    const { rows } = mockRetail();
    const match = rows[currency].find(row => row.meterName === meter && row.type === "Consumption" && !row.productName.includes("Windows"))!;
    rows[currency] = rows[currency].filter(row => row !== match);
    rows[currency].push(
      { ...match, currencyCode: currency === "USD" ? "CAD" : "USD" },
      { ...match, armRegionName: match.armRegionName === canada ? east : canada },
    );
    await expect(demoPrices()).rejects.toThrow();
  });

  it.each(["USD", "CAD"] as const)("rejects a stale %s response", async currency => {
    const { source } = mockRetail();
    source[currency] = "stale";
    await expect(demoPrices()).rejects.toThrow();
  });

  it("reports cached rates even when just one currency came from cache", async () => {
    const { source } = mockRetail();
    source.CAD = "cache";
    expect((await demoPrices()).source).toBe("cache");
  });
});
