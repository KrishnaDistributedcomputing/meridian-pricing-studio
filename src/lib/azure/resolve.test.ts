import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RetailItem } from "./client";

vi.mock("server-only", () => ({}));

type Query = { filter?: string; currency: string };
type Answer = { items: RetailItem[]; source: "live"; fetchedAt: string };
/** Each test sets how the Retail Prices API answers; calls are recorded in `calls`. */
let respond: (query: Query) => Promise<Answer> = async () => answer([]);
const calls: Query[] = [];
vi.mock("./client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./client")>()),
  queryPrices: (query: Query) => {
    calls.push(query);
    return respond(query);
  },
}));

const { quoteDrafts, unitsPerUsd } = await import("./resolve");

function item(overrides: Partial<RetailItem>): RetailItem {
  return {
    currencyCode: "USD",
    tierMinimumUnits: 0,
    retailPrice: 0,
    unitPrice: 0,
    armRegionName: "eastus",
    location: "US East",
    meterId: "m",
    meterName: "D4s v5",
    productName: "Virtual Machines Dsv5 Series",
    skuName: "D4s v5",
    serviceName: "Virtual Machines",
    serviceFamily: "Compute",
    unitOfMeasure: "1 Hour",
    type: "Consumption",
    armSkuName: "Standard_D4s_v5",
    ...overrides,
  };
}

/** A realistic Retail Prices API answer for one VM size: Linux and Windows, with every pricing model. */
const D4S_V5: RetailItem[] = [
  item({
    retailPrice: 0.192,
    savingsPlan: [
      { unitPrice: 0.13, retailPrice: 0.13, term: "1 Year" },
      { unitPrice: 0.09, retailPrice: 0.09, term: "3 Years" },
    ],
  }),
  item({ retailPrice: 0.04, skuName: "D4s v5 Spot", meterName: "D4s v5 Spot" }),
  item({ retailPrice: 0.038, skuName: "D4s v5 Low Priority", meterName: "D4s v5 Low Priority" }),
  item({ retailPrice: 0.15, type: "DevTestConsumption" }),
  item({ retailPrice: 1000, type: "Reservation", reservationTerm: "1 Year", unitOfMeasure: "1 Hour" }),
  item({ retailPrice: 2000, type: "Reservation", reservationTerm: "3 Years", unitOfMeasure: "1 Hour" }),
  item({ retailPrice: 0.376, productName: "Virtual Machines Dsv5 Series Windows" }),
  item({ retailPrice: 0.08, productName: "Virtual Machines Dsv5 Series Windows", skuName: "D4s v5 Spot", meterName: "D4s v5 Spot" }),
];

function answer(items: RetailItem[]): Answer {
  return { items, source: "live", fetchedAt: new Date().toISOString() };
}

beforeEach(() => {
  calls.length = 0;
  respond = async () => answer([]);
});

describe("quoteDrafts for a VM", () => {
  it("picks every Linux pricing model from the right meters and skips Windows ones", async () => {
    respond = async () => answer(D4S_V5);
    const { lines, warnings } = await quoteDrafts([{ kind: "vm", sku: "Standard_D4s_v5", region: "eastus", os: "linux" }], "USD");
    const line = lines[0];
    expect(warnings).toEqual([]);
    expect(line.priceSource).toBe("live");
    expect(line.hybridBenefit).toBe(false);
    expect(line.prices.standard).toMatchObject({ payg: 0.192, sp1: 0.13, sp3: 0.09, spot: 0.04, low: 0.038, ri1: 1000, ri3: 2000 });
    expect(line.prices.devtest?.payg).toBe(0.15);
    expect(line.prices.ahb).toBeUndefined();
  });

  it("prices Windows from Windows meters, with Linux compute as the hybrid benefit rate", async () => {
    respond = async () => answer(D4S_V5);
    const { lines } = await quoteDrafts(
      [
        { kind: "vm", sku: "Standard_D4s_v5", region: "eastus", os: "windows" },
        { kind: "vm", sku: "Standard_D4s_v5", region: "eastus", os: "windows-ahb" },
      ],
      "USD",
    );
    expect(lines[0].prices.standard).toMatchObject({ payg: 0.376, spot: 0.08 });
    expect(lines[0].prices.ahb?.payg).toBe(0.192);
    expect(lines[0].hybridBenefit).toBe(false);
    expect(lines[1].hybridBenefit).toBe(true);
  });

  it("asks the API for exactly this size and region", async () => {
    respond = async () => answer(D4S_V5);
    await quoteDrafts([{ kind: "vm", sku: "Standard_E8s_v5", region: "westeurope" }], "USD");
    const filter = String(calls[0]?.filter);
    expect(filter).toContain("serviceName eq 'Virtual Machines'");
    expect(filter).toContain("armRegionName eq 'westeurope'");
    expect(filter).toContain("armSkuName eq 'Standard_E8s_v5'");
  });

  it("falls back to the stored reference rate, with a warning, when the live call fails", async () => {
    respond = async () => {
      throw new Error("network down");
    };
    const { lines, warnings } = await quoteDrafts([{ kind: "vm", sku: "Standard_D4s_v5", region: "canadacentral" }], "USD");
    expect(lines[0].priceSource).toBe("reference");
    expect(lines[0].prices.standard.payg).toBe(0.214);
    expect(warnings.some((warning) => warning.includes("stored reference rate"))).toBe(true);
  });

  it("marks a size with no live or reference price as unpriced", async () => {
    respond = async () => answer([]);
    const { lines } = await quoteDrafts([{ kind: "vm", sku: "Standard_Z99s_v9", region: "eastus" }], "USD");
    expect(lines[0].priceSource).toBe("unpriced");
    expect(lines[0].prices.standard.payg).toBeUndefined();
  });

  it("keeps the order of lines", async () => {
    respond = async () => answer(D4S_V5);
    const { lines } = await quoteDrafts(
      [
        { kind: "vm", sku: "Standard_D4s_v5", region: "eastus", role: "web" },
        { kind: "vm", sku: "Standard_D4s_v5", region: "eastus", role: "api" },
      ],
      "USD",
    );
    expect(lines.map((line) => line.role)).toEqual(["web", "api"]);
  });
});

describe("unitsPerUsd", () => {
  it("is 1 for USD without calling the API", async () => {
    expect(await unitsPerUsd("USD")).toEqual({ unitsPerUsd: 1, source: "identity" });
    expect(calls).toEqual([]);
  });

  it("divides the local Linux pay-as-you-go rate by the USD one, ignoring Windows and Spot", async () => {
    respond = async ({ currency }) =>
      answer(
        currency === "USD"
          ? [item({ retailPrice: 1, productName: "Virtual Machines Windows" }), item({ retailPrice: 0.1, skuName: "D2s v5 Spot" }), item({ retailPrice: 0.1 })]
          : [item({ retailPrice: 0.137, currencyCode: "CAD" })],
      );
    const fx = await unitsPerUsd("CAD");
    expect(fx.source).toBe("live");
    expect(fx.unitsPerUsd).toBeCloseTo(1.37, 6);
  });

  it("reports unavailable when the API fails", async () => {
    respond = async () => {
      throw new Error("down");
    };
    expect(await unitsPerUsd("EUR")).toEqual({ unitsPerUsd: 1, source: "unavailable" });
  });
});
