import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as auth from "@/lib/auth";
import * as prices from "@/lib/azure/client";
import { REGIONS } from "@/lib/azure/regions";
import { defaults, priceAvd } from "@/lib/avd/model";
import { isAvdRegion, pickAvdRates } from "@/lib/avd/retail";
import { GET, POST } from "./route";

const url = "https://example.test/api/avd";
const now = "2026-12-20T22:00:00Z";
const earlier = "2026-12-20T20:10:00Z";

function fixture(region: string) {
  const row = (productName: string, meterName: string, unitOfMeasure: string, retailPrice: number) => ({
    productName, meterName, unitOfMeasure, retailPrice, currencyCode: "CAD", armRegionName: region,
    tierMinimumUnits: 0, type: "Consumption",
  } as prices.RetailItem);
  const vm = "Virtual Machines Dsv5 Series";
  const access = "Azure Virtual Desktop";
  const v2 = "Azure Files Provisioned v2";
  return [
    { ...row(vm, "D8s v5", "1 Hour", region === "eastus" ? 0.55 : 0.61),
      savingsPlan: [{ term: "1 Year", unitPrice: 0.4, retailPrice: 0.4 }] },
    { ...row(vm, "D8s v5", "1 Hour", 3504), type: "Reservation", reservationTerm: "1 Year" },
    row("Premium SSD Managed Disks", "P10 LRS Disk", "1/Month", 29),
    row("Premium Files", "Premium LRS Provisioned", "1 GB/Month", 0.24),
    row(access, "App Hosting App Users", "1/Month", region === "chilecentral" ? 11 : 8),
    row(access, "Desktop & App Hosting Desktop and App Users", "1/Month", 14),
    row(v2, "SSD LRS Provisioned Storage", "1 GiB/Hour", 0.0002),
    row(v2, "SSD LRS Provisioned IOPS", "1/Hour", 0.00005),
    row(v2, "SSD LRS Provisioned Throughput MiBPS", "1/Hour", 0.00008),
  ];
}

type Options = { stale?: string; omit?: string; unavailable?: string };
function mockQueries(opts: Options = {}) {
  return vi.spyOn(prices, "queryPrices").mockImplementation(async ({ filter = "", currency }) => {
    const region = filter.match(/^armRegionName eq '([a-z0-9]+)' and /)?.[1];
    if (!region || currency !== "CAD") throw new Error("Invalid retail scope");
    const match = (key?: string) => !!key && filter.includes(key);
    if (match(opts.unavailable)) throw new Error("Sensitive failure details");
    const items = match(opts.omit) ? [] : fixture(region).filter(item =>
      filter.includes(item.productName) || filter.includes("Standard_D8s_v5") && item.meterName === "D8s v5");
    const cached = match("Premium Files");
    return { items, fetchedAt: cached ? earlier : now, source: match(opts.stale) ? "stale" : cached ? "cache" : "live" };
  });
}

describe("AVD regional CAD retail prices", () => {
  beforeEach(() => { vi.spyOn(auth, "rateLimit").mockResolvedValue(true); });
  afterEach(() => vi.restoreAllMocks());

  it("accepts every commercial region and preserves the local AVD user price", () => {
    for (const { id, geography } of REGIONS) expect(isAvdRegion(id)).toBe(geography !== "Global");
    const rates = pickAvdRates([...fixture("chilecentral"), ...fixture("canadacentral")], "chilecentral");
    expect(rates.apps).toBe(11);
    expect(rates.reserved).toBeCloseTo(0.4);
    expect(rates.savings).toBe(0.4);
    expect(rates.v2?.throughput).toBe(0.00008);
  });

  it("defaults to Canada Central, shares only requests to the same region and keeps CAD rate timestamps", async () => {
    const calls = mockQueries();
    const responses = await Promise.all(["", "?region=eastus", "?region=canadacentral"].map(query => GET(new Request(url + query))));
    const cards = await Promise.all(responses.map(r => r.json()));
    expect(calls).toHaveBeenCalledTimes(10);
    expect(cards[0]).toEqual(cards[2]);
    expect(cards[0]).toMatchObject({ region: "canadacentral", rates: { payg: 0.61 }, externalAvailable: true });
    expect(cards[1]).toMatchObject({ region: "eastus", rates: { payg: 0.55 }, cached: true, pricedAt: new Date(earlier).toISOString() });
    expect(responses[0].headers.get("cache-control")).toBe("no-store");
  });

  it("rejects unknown, duplicate and global filters before calling Azure", async () => {
    const calls = mockQueries();
    for (const query of ["?region=", "?region=global", "?region=eastus&region=ukwest", "?flag=x", "?region=unknown", "?region=eastus&currency=USD"]) {
      expect((await GET(new Request(url + query))).status).toBe(400);
    }
    expect(calls).not.toHaveBeenCalled();
  });

  it("protects live refresh and scopes it to the requested region", async () => {
    const calls = mockQueries();
    const force = vi.spyOn(prices, "withLivePrices");
    const refresh = (site: string) => POST(new Request(url + "?region=uksouth", { method: "POST", headers: { "sec-fetch-site": site } }));
    expect((await refresh("cross-site")).status).toBe(403);
    expect(calls).not.toHaveBeenCalled();
    expect((await (await refresh("same-origin")).json()).region).toBe("uksouth");
    expect(force).toHaveBeenCalledOnce();
    vi.mocked(auth.rateLimit).mockResolvedValueOnce(false);
    expect((await refresh("same-origin")).status).toBe(429);
    expect(force).toHaveBeenCalledOnce();
  });

  it("never borrows a missing meter or a savings plan from a second region", () => {
    const rows = fixture("eastus");
    const mixed = [...rows, ...fixture("canadacentral")];
    expect(() => pickAvdRates(mixed.filter(r => r !== rows[2]), "eastus")).toThrow(/P10 LRS Disk.*East US/);
    expect(() => pickAvdRates(mixed.filter(r => r !== rows[1]), "eastus")).toThrow(/1-year reservation/);
    expect(() => pickAvdRates([...mixed, rows[0]], "eastus")).toThrow(/D8s v5/);
    rows[0].savingsPlan = [];
    expect(() => pickAvdRates(mixed, "eastus")).toThrow(/savings plan/);
  });

  it("prices the internal pool alone if both external user prices cannot be verified", async () => {
    mockQueries({ omit: "Windows Virtual Desktop" });
    const response = await GET(new Request(url + "?region=malaysiawest"));
    const card = await response.json();
    expect(response.status).toBe(200);
    expect(card).toMatchObject({ region: "malaysiawest", externalAvailable: false });
    expect(card.warning).toContain("Malaysia West");
    expect(card.rates).not.toHaveProperty("apps");
    expect(card.rates).not.toHaveProperty("desktop");
    expect(() => priceAvd(defaults, card.rates)).toThrow();
    const internal = priceAvd({ ...defaults, external: { ...defaults.external, users: 0 } }, card.rates);
    expect(internal.sum("budget")).toBe(internal.internal.budget);
    expect(internal.sum("budget")).toBeGreaterThan(0);
  });

  it("keeps each verified access tier and omits incomplete storage plans", async () => {
    const rows = fixture("eastus");
    const rates = pickAvdRates(rows.filter(r => r !== rows[4] && r !== rows[7]), "eastus");
    expect(rates).not.toHaveProperty("v2");
    expect(rates).not.toHaveProperty("apps");
    expect(rates.desktop).toBe(14);
    expect(priceAvd(defaults, rates).external.access).toBe(1400);
    expect(() => priceAvd({ ...defaults, desktops: 99 }, rates)).toThrow(/access/);
    const onlyApps = pickAvdRates(rows.filter(r => r !== rows[5]), "eastus");
    expect(onlyApps).not.toHaveProperty("desktop");
    expect(priceAvd({ ...defaults, desktops: 0 }, onlyApps).external.access).toBe(800);
    expect(() => priceAvd(defaults, onlyApps)).toThrow(/access/);
    mockQueries({ unavailable: "Azure Files Provisioned v2" });
    const card = await (await GET(new Request(url))).json();
    expect(card.rates).toMatchObject({ files: 0.24, apps: 8 });
    expect(card.rates).not.toHaveProperty("v2");
  });

  it("requires an explicit choice of v2 where Premium Files is missing and never mixes regions", async () => {
    mockQueries({ omit: "Premium Files" });
    const response = await GET(new Request(url + "?region=taiwannorthwest"));
    const card = await response.json();
    expect(response.status).toBe(200);
    expect(card.rates).not.toHaveProperty("files");
    expect(card.rates.v2).toEqual({ storage: 0.0002, iops: 0.00005, throughput: 0.00008 });
    expect(() => priceAvd(defaults, card.rates)).toThrow(/v1 Azure Files/);
    expect(priceAvd({ ...defaults, v2: true }, card.rates).sum("capacityCost")).toBeGreaterThan(0);
    const rows = fixture("swedensouth");
    const missing = rows.filter(r => r !== rows[3] && r !== rows[8]);
    expect(() => pickAvdRates([...missing, ...fixture("eastus")], "swedensouth")).toThrow(/FSLogix.*Sweden South/);
  });

  it("returns a regional error when neither profile tier can be verified", async () => {
    mockQueries({ unavailable: "Premium Files", stale: "Azure Files Provisioned v2" });
    const response = await GET(new Request(url + "?region=swedensouth"));
    expect(response.status).toBe(503);
    expect((await response.json()).error).toMatch(/FSLogix.*Sweden South/);
  });

  it("returns useful, sanitized rate errors for stale, missing and failed required prices", async () => {
    for (const opts of [{ stale: "Premium SSD" }, { omit: "Premium SSD" }, { unavailable: "Premium SSD" }]) {
      const calls = mockQueries(opts);
      const response = await GET(new Request(url + "?region=eastus"));
      expect(response.status).toBe(503);
      const body = await response.json();
      expect(body.region).toBe("eastus");
      expect(body.error).toMatch(/P10 LRS [Dd]isk.*East US/);
      expect(body.error).not.toContain("Sensitive");
      calls.mockRestore();
    }
  });
});
