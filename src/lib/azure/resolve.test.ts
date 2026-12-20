import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RetailItem } from "./client";
import { costLine } from "../pricing/engine";
import { templateDrafts } from "../templates";

vi.mock("server-only", () => ({}));

type Query = { filter?: string; currency: string };
type Answer = { items: RetailItem[]; source: "live" | "cache" | "stale"; fetchedAt: string };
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

  it("retains a valid three-year rate without assuming a PAYG baseline from reference prices", async () => {
    respond = async () => answer([item({ retailPrice: 1800, type: "Reservation", reservationTerm: "3 Years" })]);
    const { lines } = await quoteDrafts([
      { kind: "vm", sku: "Standard_D4s_v5", region: "canadacentral", model: "ri-3" },
    ], "USD");
    expect(lines[0].priceSource).toBe("live");
    expect(costLine(lines[0], { eaDiscountPct: 0, hybridBenefit: false, devTest: false })).toMatchObject({
      monthly: 50, unpriced: false, savingsPct: null,
    });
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

describe("architecture pricing", () => {
  const terms = { eaDiscountPct: 0, hybridBenefit: false, devTest: false };
  function role(id: string, name: string) {
    return templateDrafts(id, "")!.drafts.find(draft => draft.role === name)!;
  }

  it("uses Azure Files for FSLogix, counts only billable tunnels, and pins Defender P2", () => {
    expect(role("avd", "FSLogix profiles")).toMatchObject({ productName: "Files v2", skuEquals: "Hot ZRS", usage: 2000 });
    expect(role("landing-zone", "Site-to-site connections")).toMatchObject({ skuEquals: "VpnGw2", quantity: 0 });
    for (const id of ["landing-zone", "windows-migration", "enterprise-bom"]) {
      const defender = templateDrafts(id, "")!.drafts.find(d => d.serviceName === "Microsoft Defender for Cloud");
      expect(defender).toMatchObject({ skuEquals: "Standard P2", meterName: "Standard P2 Node" });
    }
  });

  it("uses the base compute plus the zone surcharge only for a bundled SQL database", async () => {
    const draft = role("three-tier", "SQL Database HA");
    const service = { serviceName: "SQL Database", productName: "General Purpose - Compute Gen5" };
    const zone = item({ ...service, skuName: "4 vCore Zone Redundancy", meterName: "Zone Redundancy vCore", retailPrice: 0.438384 });
    const base = item({ ...service, skuName: "4 vCore", meterName: "vCore", retailPrice: 0.73064 });
    respond = async ({ filter }) => answer(filter?.includes("priceType eq 'Reservation'") ? [] : [filter?.includes("skuName eq '4 vCore'") ? base : zone]);
    const { lines } = await quoteDrafts([draft, { ...draft, includeBaseCompute: false }], "USD");
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(853.38752, 5);
    expect(costLine(lines[1], terms).monthly).toBeCloseTo(320.02032, 5);
    respond = async () => answer([zone]);
    const partial = await quoteDrafts([draft], "USD");
    expect(costLine(partial.lines[0], terms).unpriced).toBe(true);
    expect(partial.warnings.join(" ")).toContain("incomplete");
  });

  it("does not price the Free AKS control plane from the paid FreeTierInfrastructureCost meter", async () => {
    const disk = item({ meterName: "P20 LRS Disk", retailPrice: 10 });
    respond = async ({ filter }) => answer(filter?.includes("Storage") ? [disk] : D4S_V5);
    const { lines } = await quoteDrafts([role("dev-test", "AKS: Test cluster")], "USD");
    expect(lines[0].components.map(c => c.label)).not.toContain("AKS cluster");
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(3 * (2000 / 36 + 10));
  });

  it("covers the vision CPU pool with PAYG when there is no reservation in the region", async () => {
    const draft = role("ai-vision", "AKS: Pre-processing");
    respond = async ({ filter }) => answer([filter?.includes("Storage")
      ? item({ meterName: "P20 LRS Disk", retailPrice: 73.22 })
      : item({ retailPrice: 0.677 })]);
    const { lines, warnings } = await quoteDrafts([draft, { ...draft, model: "ri-3" }], "USD");
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(2269.72);
    expect(costLine(lines[1], terms).unpriced).toBe(true);
    expect(warnings.join(" ")).toContain("ri-3 price is incomplete");
  });

  it("distinguishes the Microsoft network, public routing and intercontinental brackets", async () => {
    const transfer = { serviceName: "Bandwidth", meterName: "Standard Data Transfer Out", unitOfMeasure: "1 GB" };
    const mgn = { ...transfer, productName: "Rtn Preference: MGN" };
    const inter = { ...transfer, productName: "Bandwidth Inter-Region", meterName: "Inter Continent Data Transfer Out - NAM or EU To Any" };
    respond = async () => answer([
      item({ ...transfer, productName: "Bandwidth - Routing Preference: Internet", retailPrice: 0.08 }),
      item(mgn), item({ ...mgn, retailPrice: 0.087, tierMinimumUnits: 100 }),
      item(inter), item({ ...inter, retailPrice: 0.05, tierMinimumUnits: 5 }),
    ]);
    const { lines } = await quoteDrafts([
      role("web-postgres", "Internet egress"),
      { kind: "bandwidth", region: "canadacentral", mode: "inter-region", destination: "East Asia", gb: 15 },
    ], "USD");
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(34.8);
    expect(costLine(lines[1], terms).monthly).toBeCloseTo(0.5);
    expect(calls[1].filter).toContain("Intercontinental");
  });

  it("keeps Dev/Test rates out of the standard book even when they appear first", async () => {
    respond = async () => answer([item({ type: "DevTestConsumption", retailPrice: 1 }), item({ retailPrice: 3 })]);
    const { lines } = await quoteDrafts([{ kind: "meter", serviceName: "Example" }], "USD");
    expect(lines[0].prices.standard.payg).toBe(3);
    expect(lines[0].prices.devtest?.payg).toBe(1);
  });

  it("does not substitute Linux for a missing Windows license", async () => {
    respond = async () => answer([item({ retailPrice: 0.20 })]);
    const { lines } = await quoteDrafts([{ kind: "vm", os: "windows" }, { kind: "vm", os: "windows-ahb" }], "USD");
    expect(costLine(lines[0], terms).unpriced).toBe(true);
    expect(costLine(lines[1], terms).monthly).toBeCloseTo(146);
  });

  it("keeps the original fetch date on cached or stale rates, including multi-meter lines", async () => {
    const old = "2026-03-01T00:00:00.000Z";
    respond = async ({ filter }) => filter?.includes("Storage")
      ? { items: [item({ meterName: "P20 LRS Disk", retailPrice: 10 })], source: "stale", fetchedAt: old }
      : { items: D4S_V5, source: "cache", fetchedAt: "2026-03-02T00:00:00.000Z" };
    const { lines, warnings } = await quoteDrafts([role("three-tier", "Web tier"), role("three-tier", "Application tier")], "USD");
    expect(lines[0].priceSource).toBe("cache");
    expect(lines[1]).toMatchObject({ priceSource: "stale", pricedAt: old });
    expect(warnings.join(" ")).toContain("stale");
  });
});

it("keeps the original workload order when two retail lookups finish out of sequence", async () => {
  let active = 0;
  let peak = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const finished: string[] = [];
  respond = async ({ filter }) => {
    const name = filter?.match(/meterName eq '([^']+)'/)?.[1] ?? "";
    peak = Math.max(++active, peak);
    if (name === "First") await gate;
    if (name === "Second") release();
    finished.push(name);
    active--;
    return answer([item({ serviceName: "Storage", meterName: name, retailPrice: name === "First" ? 1 : 2 })]);
  };
  const roles = ["First", "Second", "Third"];
  const { lines } = await quoteDrafts(roles.map(role => ({
    kind: "meter", role, region: "eastus", serviceName: "Storage", meterName: role,
  })), "USD", 2);
  expect(peak).toBe(2);
  expect(finished[0]).toBe("Second");
  expect(lines.map(line => line.role)).toEqual(roles);
  expect(lines.map(line => line.prices.standard.payg)).toEqual([1, 2, 2]);
});
