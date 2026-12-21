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

const { quoteDrafts, unitsPerUsd, vmRetailRows, searchMetersWithAge } = await import("./resolve");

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

function p20(retailPrice: number, armRegionName = "eastus") {
  return item({ retailPrice, armRegionName, serviceName: "Storage", productName: "Premium SSD Managed Disks",
    skuName: "P20 LRS", meterName: "P20 LRS Disk", unitOfMeasure: "1/Month" });
}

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

  it("bills only scheduled Windows licence hours on top of committed compute", async () => {
    const dev = item({ type: "DevTestConsumption", retailPrice: 0.192, productName: "Virtual Machines Dsv5 Series Windows" });
    respond = async () => answer([...D4S_V5, dev]);
    const draft = { kind: "vm", region: "eastus", os: "windows", hoursPerMonth: 100 };
    const { lines } = await quoteDrafts([
      { ...draft, model: "ri-1" }, { ...draft, model: "sp-1" },
      { ...draft, model: "ri-1", os: "windows-ahb" }, draft,
    ], "USD");
    const terms = { eaDiscountPct: 0, hybridBenefit: false, devTest: false };
    expect(lines[0].prices.standard.commitmentLicenseHourly).toBeCloseTo(0.184);
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(1000 / 12 + 18.4);
    expect(costLine(lines[1], terms).monthly).toBeCloseTo(0.13 * 730 + 18.4);
    expect(costLine(lines[2], terms).monthly).toBeCloseTo(1000 / 12);
    expect(costLine(lines[3], terms).monthly).toBeCloseTo(37.6);
    expect(costLine(lines[3], { ...terms, devTest: true }).monthly).toBeCloseTo(19.2);
    respond = async () => answer(D4S_V5.slice(1));
    const incomplete = await quoteDrafts([{ ...draft, model: "ri-1" }], "USD");
    expect(costLine(incomplete.lines[0], terms).unpriced).toBe(true);
  });

  it("isolates VM regions, SKU, currency, tier and rate type, and rejects conflicting prices", () => {
    const shared = item({ retailPrice: 0.192, isPrimaryMeterRegion: false });
    const candidates = [shared, item({ retailPrice: 1, armSkuName: "Standard_D8s_v5" }),
      item({ retailPrice: 1, armRegionName: "westus" }), item({ retailPrice: 1, currencyCode: "CAD" }),
      item({ retailPrice: 1, skuName: "Spot Plus" }), item({ retailPrice: 1, meterName: "D4s v5 Promo" }),
      item({ retailPrice: 1, tierMinimumUnits: 1 }), item({ retailPrice: 1, unitOfMeasure: "1/Month" }),
      item({ retailPrice: 0 }), item({ retailPrice: Number.NaN })];
    const select = (rows: RetailItem[]) => vmRetailRows(rows, "Standard_D4s_v5", "USD", "eastus");
    expect(select(candidates)).toEqual([shared]);
    expect(select([...candidates, item({ retailPrice: 3 })])).toEqual([]);
  });

  it("retains a valid three-year rate without assuming a PAYG baseline from reference prices", async () => {
    respond = async () => answer([item({ armRegionName: "canadacentral", retailPrice: 1800, type: "Reservation", reservationTerm: "3 Years" })]);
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

  it("keeps the Linux reference out of the standard Windows and SQL books when benefit eligibility changes", async () => {
    const draft = { kind: "vm", sku: "Standard_D4s_v5", region: "canadacentral", os: "windows-ahb" };
    const { lines } = await quoteDrafts([draft, { ...draft, hybridBenefit: false }, { ...draft, os: "sql" }], "USD");
    expect(lines[0].prices.ahb?.payg).toBe(0.214);
    expect(lines[0].prices.standard.payg).toBeUndefined();
    expect(lines[1].priceSource).toBe("unpriced");
    expect(lines[2].priceSource).toBe("unpriced");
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
        (currency === "USD"
          ? [item({ retailPrice: 1, productName: "Virtual Machines Windows" }), item({ retailPrice: 0.1, skuName: "D2s v5 Spot" }), item({ retailPrice: 0.1 })]
          : [item({ retailPrice: 0.137, currencyCode: "CAD" })]).map(x => ({ ...x, armSkuName: "Standard_D2s_v5" })),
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
    expect(role("landing-zone", "Site-to-site connections")).toMatchObject({ skuEquals: "VpnGw2AZ", quantity: 0 });
    for (const id of ["landing-zone", "windows-migration", "enterprise-bom"]) {
      const defender = templateDrafts(id, "")!.drafts.find(d => d.serviceName === "Microsoft Defender for Cloud");
      expect(defender).toMatchObject({ skuEquals: "Standard P2", meterName: "Standard P2 Node" });
    }
  });

  it("uses the base compute plus the zone surcharge only for a bundled SQL database", async () => {
    const draft = role("three-tier", "SQL Database HA");
    const service = { armRegionName: String(draft.region), serviceName: "SQL Database", productName: "General Purpose - Compute Gen5" };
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

  it("uses SQL GP Gen5 savings plan rates per vCore, distinguishing the raw ZR add-on from the bundle", async () => {
    const draft = { ...role("three-tier", "SQL Database HA"), region: "eastus", model: "sp-1" };
    const service = { serviceName: "SQL Database", productName: "SQL Database Single/Elastic Pool General Purpose - Compute Gen5" };
    const plan = (price: number) => [{ unitPrice: price, retailPrice: price, term: "1 Year" }];
    const zone = item({ ...service, skuName: "4 vCore Zone Redundancy", meterName: "Zone Redundancy vCore", retailPrice: 0.36532, savingsPlan: plan(0.073064) });
    const base = item({ ...service, skuName: "4 vCore", meterName: "vCore", retailPrice: 0.608868, savingsPlan: plan(0.1217736) });
    const reservations = [item({ ...service, type: "Reservation", reservationTerm: "1 Year", skuName: "vCore", meterName: "vCore", retailPrice: 867 }),
      item({ ...service, type: "Reservation", reservationTerm: "1 Year", skuName: "vCore ZR Zone Redundancy", meterName: "Zone Redundancy vCore", retailPrice: 520 })];
    respond = async ({ filter }) => answer(filter?.includes("priceType eq 'Reservation'") ? reservations : [filter?.includes("skuName eq '4 vCore'") ? base : zone]);
    const { lines } = await quoteDrafts([draft, { ...draft, includeBaseCompute: false }], "USD");
    expect(costLine(lines[0], terms).monthly).toBeCloseTo((0.1217736 + 0.073064) * 4 * 730);
    expect(costLine(lines[1], terms).monthly).toBeCloseTo(0.073064 * 4 * 730);
    expect(lines[0].prices.standard.ri1).toBe((867 + 520) * 4);
    expect(lines[1].prices.standard.ri1).toBe(520 * 4);
  });

  it("charges Automatic vCPUs for each pool and carries the explicit AKS Hybrid Benefit", async () => {
    const fee = (meterName: string, retailPrice: number) => item({ serviceName: "Azure Kubernetes Service", meterName, retailPrice });
    respond = async ({ filter }) => answer(filter?.includes("Storage") ? [p20(10)] :
      filter?.includes("Kubernetes") ? [fee("Automatic General Purpose", 0.007841), fee("Automatic Hosted Control Plane", 0.16)] : D4S_V5);
    const draft = { kind: "aks", tier: "automatic", nodes: 3, region: "eastus", hoursPerMonth: 100 };
    const { lines } = await quoteDrafts([draft, { ...draft, includeClusterFee: false },
      { ...draft, os: "windows-ahb", tier: "free" }], "USD");
    const pool = 3 * (0.192 * 100 + 10);
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(pool + 3 * 4 * 100 * 0.007841 + 730 * 0.16);
    expect(costLine(lines[1], terms).monthly).toBeCloseTo(pool + 3 * 4 * 100 * 0.007841);
    expect(lines[2].hybridBenefit).toBe(true);
    expect(costLine(lines[2], terms).monthly).toBeCloseTo(pool);
  });

  it("uses the LTS meter for AKS Premium without adding the Standard fee", async () => {
    const fee = (meterName: string, retailPrice: number) => item({ serviceName: "Azure Kubernetes Service", meterName, retailPrice });
    respond = async () => answer([p20(10), ...D4S_V5, fee("Standard Uptime SLA", 0.1), fee("Standard Long Term Support", 0.6)]);
    const draft = { kind: "aks", tier: "Premium", nodes: 1, region: "eastus", hoursPerMonth: 100 };
    const { lines } = await quoteDrafts([draft, { ...draft, tier: "standard" }], "USD");
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(10 + 100 * 0.192 + 730 * 0.6);
    expect(lines[0].spec).toContain("Premium");
    expect(costLine(lines[1], terms).monthly).toBeCloseTo(10 + 100 * 0.192 + 730 * 0.1);
  });

  it("does not price the Free AKS control plane from the paid FreeTierInfrastructureCost meter", async () => {
    const disk = p20(10);
    respond = async ({ filter }) => answer(filter?.includes("Storage") ? [disk] : D4S_V5);
    const { lines } = await quoteDrafts([role("dev-test", "AKS: Test cluster")], "USD");
    expect(lines[0].components.map(c => c.label)).not.toContain("AKS cluster");
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(3 * (2000 / 36 + 10));
  });

  it("covers the vision CPU pool with PAYG when there is no reservation in the region", async () => {
    const draft = role("ai-vision", "AKS: Pre-processing");
    respond = async ({ filter }) => answer([filter?.includes("Storage")
      ? p20(73.22, String(draft.region))
      : item({ retailPrice: 0.677, armRegionName: String(draft.region), armSkuName: String(draft.sku) })]);
    const { lines, warnings } = await quoteDrafts([draft, { ...draft, model: "ri-3" }], "USD");
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(2269.72);
    expect(costLine(lines[1], terms).unpriced).toBe(true);
    expect(warnings.join(" ")).toContain("ri-3 price is incomplete");
  });

  it("distinguishes the Microsoft network, public routing and intercontinental brackets", async () => {
    const transfer = { serviceName: "Bandwidth", meterName: "Standard Data Transfer Out", unitOfMeasure: "1 GB" };
    const mgn = { ...transfer, armRegionName: "canadacentral", productName: "Rtn Preference: MGN" };
    const inter = { ...transfer, armRegionName: "Intercontinental", productName: "Bandwidth Inter-Region", meterName: "Inter Continent Data Transfer Out - NAM or EU To Any" };
    respond = async () => answer([
      item({ ...transfer, productName: "Bandwidth - Routing Preference: Internet", retailPrice: 0.08 }),
      item({ ...mgn, armRegionName: "eastus", retailPrice: 0.09 }),
      item({ ...inter, armRegionName: "canadacentral", retailPrice: 0.03 }),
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

  it("prices only regional monthly Blob capacity and keeps the correct tier boundary", async () => {
    const hot = item({ serviceName: "Storage", productName: "General Block Blob v2", skuName: "Hot ZRS",
      meterName: "Hot ZRS Data Stored", unitOfMeasure: "1 GB/Month", retailPrice: 0.026 });
    const noise = [{ ...hot, armRegionName: "westus", retailPrice: 0.03 }, { ...hot, unitOfMeasure: "1 Hour" },
      { ...hot, productName: "Other storage", retailPrice: 0.04 }];
    respond = async () => answer([...noise, hot, { ...hot, tierMinimumUnits: 51200, retailPrice: 0.02496 }]);
    const draft = { kind: "storage", region: "eastus", redundancy: "ZRS", gb: 51300 };
    const { lines } = await quoteDrafts([draft], "USD");
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(51200 * 0.026 + 100 * 0.02496);
    respond = async () => answer(noise);
    expect(costLine((await quoteDrafts([draft], "USD")).lines[0], terms).unpriced).toBe(true);
  });

  it("requires an unambiguous monthly Site Recovery rate in the source region", async () => {
    const fee = item({ serviceName: "Azure Site Recovery", productName: "Azure Site Recovery", skuName: "Azure",
      meterName: "VM Replicated to Azure", unitOfMeasure: "1/Month", retailPrice: 25 });
    const draft = { kind: "vm", region: "eastus", quantity: 2, siteRecovery: { targetRegion: "westus", changeGb: 0 } };
    const noisy = [{ ...fee, armRegionName: "westus", retailPrice: 30 }, { ...fee, unitOfMeasure: "1 Hour", retailPrice: 0.01 }];
    respond = async () => answer([...noisy, fee, ...D4S_V5]);
    const result = await quoteDrafts([draft], "USD");
    expect(costLine(result.lines[0], terms).monthly).toBeCloseTo(2 * (730 * 0.192 + 25));
    respond = async () => answer([fee, { ...fee, retailPrice: 30 }, ...D4S_V5]);
    expect(costLine((await quoteDrafts([draft], "USD")).lines[0], terms).unpriced).toBe(true);
  });

  it("matches Redis PAYG and reservations to the requested region, SKU and HA configuration", async () => {
    const base = item({ serviceName: "Redis Cache", productName: "Azure Managed Redis - Balanced", skuName: "B10",
      meterName: "B10 Cache Instance", retailPrice: 0.315 });
    const commitment = { ...base, type: "Reservation", reservationTerm: "1 Year", retailPrice: 1794 };
    const noise = [{ ...base, armRegionName: "westus", retailPrice: 1 },
      { ...base, skuName: "B100", meterName: "B100 High Availability", retailPrice: 5 },
      { ...commitment, armRegionName: "westus", retailPrice: 2130 }];
    respond = async () => answer([...noise, base, commitment]);
    const draft = { kind: "redis", region: "eastus", sku: "B10", ha: true };
    const { lines } = await quoteDrafts([draft, { ...draft, model: "ri-1" }], "USD");
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(2 * 730 * 0.315);
    expect(costLine(lines[1], terms).monthly).toBeCloseTo(2 * 1794 / 12);
    respond = async () => answer([base, commitment, { ...commitment, retailPrice: 1795 }]);
    expect(costLine((await quoteDrafts([{ ...draft, model: "ri-1" }], "USD")).lines[0], terms).unpriced).toBe(true);
  });

  it("keeps Dev/Test rates out of the standard book even when they appear first", async () => {
    respond = async () => answer([item({ serviceName: "Example", type: "DevTestConsumption", retailPrice: 1 }), item({ serviceName: "Example", retailPrice: 3 })]);
    const { lines } = await quoteDrafts([{ kind: "meter", serviceName: "Example" }], "USD");
    expect(lines[0].prices.standard.payg).toBe(3);
    expect(lines[0].prices.devtest?.payg).toBe(1);
  });

  it("does not substitute Linux for a missing Windows license", async () => {
    respond = async () => answer([item({ retailPrice: 0.20 })]);
    const { lines } = await quoteDrafts([{ kind: "vm", os: "windows", region: "eastus" }, { kind: "vm", os: "windows-ahb", region: "eastus" }], "USD");
    expect(costLine(lines[0], terms).unpriced).toBe(true);
    expect(costLine(lines[1], terms).monthly).toBeCloseTo(146);
  });

  it("keeps the original fetch date on cached or stale rates, including multi-meter lines", async () => {
    const old = "2026-03-01T00:00:00.000Z";
    respond = async ({ filter }) => filter?.includes("Storage")
      ? { items: [p20(10, "canadacentral")], source: "stale", fetchedAt: old }
      : { items: D4S_V5.map(row => ({ ...row, armRegionName: "canadacentral", armSkuName: filter?.match(/armSkuName eq '([^']+)'/)?.[1] })), source: "cache", fetchedAt: "2026-03-02T00:00:00.000Z" };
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

describe("meter matching and disk pricing", () => {
  const terms = { eaDiscountPct: 0, hybridBenefit: false, devTest: false };

  it("uses only global meters on Global and groups complete catalogs before limiting rows", async () => {
    const global = item({ armRegionName: "Global", serviceName: "Storage", retailPrice: 2 });
    respond = async () => answer([item({ serviceName: "Storage", retailPrice: 4 }), ...Array(90).fill(global)]);
    const result = await searchMetersWithAge({ region: "global", currency: "USD", serviceName: "Storage" });
    expect(result.items).toHaveLength(90);
    const { lines } = await quoteDrafts([{ kind: "meter", serviceName: "Storage", region: "global" }], "USD");
    expect(lines[0].prices.standard.payg).toBe(2);
    expect(calls.every(q => q.filter?.includes("armRegionName eq 'Global'"))).toBe(true);
  });

  it("rejects conflicting and incomplete tier ladders, and respects Dev/Test thresholds", async () => {
    const draft = { kind: "meter", region: "eastus", serviceName: "Storage", usage: 12 };
    const row = (retailPrice: number, tierMinimumUnits = 0) => item({ serviceName: "Storage", unitOfMeasure: "1 GB", retailPrice, tierMinimumUnits });
    for (const rows of [[row(1), row(2)], [row(1, 5)], [row(1), row(-1, 10)]]) {
      respond = async () => answer(rows);
      const result = await quoteDrafts([draft], "USD");
      expect(costLine(result.lines[0], terms).unpriced).toBe(true);
    }
    respond = async () => answer([row(2), ...[row(0), row(1, 5)].map(r => ({ ...r, type: "DevTestConsumption" }))]);
    const result = await quoteDrafts([draft], "USD");
    expect(costLine(result.lines[0], { ...terms, devTest: true }).monthly).toBe(7);
  });

  it("uses regional operations, caps SSD charges per disk, and requires requested extras", async () => {
    const disk = { kind: "disk", region: "eastus", series: "standard-ssd", size: "E10", redundancy: "ZRS", count: 2 };
    const row = (meterName: string, retailPrice: number, unitOfMeasure: string) => item({
      serviceName: "Storage", productName: "Standard SSD Managed Disks", meterName, retailPrice, unitOfMeasure });
    const main = row("E10 ZRS Disk", 14.4, "1/Month");
    respond = async () => answer([main, row("E10 ZRS Disk Operations", 0.002, "10K"),
      row("Disk Transactions ZRS Disk Operations", 0.003, "10K")]);
    const { lines } = await quoteDrafts([{ ...disk, operations: 1e9 }], "USD");
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(2 * (14.4 + 428_000 * 730 / 10_000 * 0.003));
    respond = async () => answer([main]);
    const incomplete = await quoteDrafts([{ ...disk, operations: 500 }, { ...disk, snapshotGb: 100 }], "USD");
    for (const line of incomplete.lines) expect(costLine(line, terms).unpriced).toBe(true);
  });

  it("prices provisioned capacity, IOPS and throughput per disk and rejects invalid sizes", async () => {
    const disk = { kind: "disk", region: "eastus", series: "premium-v2", size: "128", count: 2 };
    const rate = (name: string, retailPrice: number, tierMinimumUnits = 0, ultra = false) => {
      const skuName = ultra ? "Ultra LRS" : "Premium LRS";
      return item({ serviceName: "Storage", productName: ultra ? "Ultra Disks" : "Azure Premium SSD v2",
        skuName, meterName: `${skuName} Provisioned ${name}`, retailPrice, tierMinimumUnits,
        unitOfMeasure: name === "Capacity" ? "1 GiB/Hour" : "1/Hour" });
    };
    respond = async () => answer([rate("Capacity", 0.00011), rate("IOPS", 0), rate("IOPS", 0.000007, 3000),
      rate("Throughput (MBps)", 0), rate("Throughput (MBps)", 0.000055, 125), rate("Capacity", 0.000164, 0, true),
      rate("IOPS", 0.000068, 0, true), rate("Throughput (MBps)", 0.000479, 0, true)]);
    const { lines } = await quoteDrafts([disk, { ...disk, iops: 5000, throughputMbps: 500 }, { ...disk, series: "ultra" },
      { ...disk, size: "P20" }, { ...disk, iops: 90000 }], "USD");
    expect(costLine(lines[0], terms).monthly).toBeCloseTo(2 * 730 * 128 * 0.00011);
    expect(costLine(lines[1], terms).monthly).toBeCloseTo(2 * 730 * (128 * 0.00011 + 2000 * 0.000007 + 375 * 0.000055));
    expect(costLine(lines[2], terms).monthly).toBeCloseTo(2 * 730 * (128 * 0.000164 + 100 * 0.000068 + 0.000479));
    for (const line of lines.slice(3)) expect(costLine(line, terms).unpriced).toBe(true);
  });
});

describe("ExpressRoute metered provider circuits", () => {
  it("preserves the billing zone and charges for circuits once a month and outbound data once per GB", async () => {
    const [circuit, transfer] = templateDrafts("expressroute","canadacentral")!.drafts;
    const base = { serviceName: "ExpressRoute", productName: "ExpressRoute", skuName: "1 Gbps Metered Data", armRegionName:"Zone 2" };
    const rows = [
      item({ ...base, meterName: String(circuit.meterName), retailPrice:436, unitOfMeasure:"1/Month" }),
      item({ ...base, meterName: String(transfer.meterName), retailPrice:0.05, unitOfMeasure:"1 GB" }),
    ];
    respond = async () => answer([...rows, ...rows.map(row=>({...row,armRegionName:"Zone 1",retailPrice:1}))]);
    const {lines} = await quoteDrafts([{...circuit,region:"zone2",quantity:2},{...transfer,region:"zone2",usage:2000}],"USD");
    expect(calls.every(call=>call.filter?.includes("armRegionName eq 'Zone 2'"))).toBe(true);
    expect(lines.map(line=>line.region)).toEqual(["zone2","zone2"]);
    expect(lines.map(line=>costLine(line,{eaDiscountPct:0,hybridBenefit:false,devTest:false}).monthly)).toEqual([872,100]);
  });
});
