import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/calculator/quote/route";
import * as auth from "../auth";
import * as azure from "../azure/client";
import { orgId } from "../tenant";
import type { PriceQuery, RetailItem } from "../azure/client";
import { newDraft, SERVICES } from "../calculator-builder";
import { quoteBatch, readBatch } from "./quote";
import { compare, quoteProblem } from "./comparison";
import { RateError } from "./types";

function input(id: string, overrides: Record<string, string> = {}, region = "canadacentral") {
  const draft = newDraft(SERVICES.find((s) => s.id === id)!, region);
  return { service: id, region, quantity: "1", values: { ...draft.values, ...overrides } };
}

const vm = input("vm");
const disk = input("disk");
const compute: RetailItem = {
  serviceName: "Virtual Machines", productName: "Virtual Machines Dsv5 Series", meterName: "D4s v5",
  skuName: "D4s v5", armSkuName: "Standard_D4s_v5", meterId: "vm-rate", tierMinimumUnits: 0,
  type: "Consumption", unitOfMeasure: "1 Hour", location: "Canada Central", armRegionName: "canadacentral",
  serviceFamily: "Compute", currencyCode: "CAD", retailPrice: 0.25, unitPrice: 0.25,
};
const premium: RetailItem = {
  ...compute, serviceName: "Storage", productName: "Premium SSD Managed Disks", meterName: "P10 LRS Disk",
  skuName: "P10 LRS", armSkuName: "Premium_LRS", meterId: "disk-rate", serviceFamily: "Storage",
  unitOfMeasure: "1/Month", retailPrice: 25, unitPrice: 25,
};
const fetchedAt = "2026-01-10T00:00:00.000Z";
const older = "2026-01-09T12:00:00.000Z";
const answer = (items: RetailItem[], source: "cache" | "stale" | "live" = "live", at = fetchedAt) =>
  ({ items, source, fetchedAt: at });

describe("calculator price request", () => {
  it("uses server-defined services and strips untrusted metadata and pricing fields", () => {
    const received = { ...vm, role: "Private workload", notes: "Private notes", region: " canadacentral ",
      currency: "USD", values: { ...vm.values, rate: "1" }, price: 0 };
    const batch = readBatch({ drafts: [received], currency: "CAD", discountPct: 99 });
    expect(batch).toEqual({ currency: "CAD", drafts: [newDraft(SERVICES.find((s) => s.id === "vm")!, "canadacentral")] });
  });

  it("rejects malformed, unsupported and oversized requests before any price lookup", () => {
    for (const malformed of [null, [], { currency: "USD", drafts: [] }, { currency: "USD", drafts: Array(11).fill(vm) },
      { currency: "XYZ", drafts: [vm] }, { currency: ["CAD"], drafts: [vm] }]) {
      expect(() => readBatch(malformed)).toThrow(RateError);
    }
    for (const bad of [null, [], { ...vm, service: "unknown" }, { ...vm, region: "global" }, { ...vm, quantity: "0" },
      { ...vm, quantity: "0x10" }, input("vm", { hours: "0xff" }), { ...vm, values: [] }, { ...vm, values: {} }, { ...vm, quantity: 1 }, input("vm", { sku: "Standard_ Invalid" }),
      input("vm", { sku: "Standard_" + "x".repeat(181) }), input("vm", { hours: "Infinity" }),
      input("vm", { sku: "Standard_D4s_v5\n" }), input("blob", { sku: "Standard_ZRS", tier: "Archive" })]) {
      expect(() => readBatch({ currency: "CAD", drafts: [vm, bad] })).toThrow(RateError);
    }
  });
});

describe("calculator retail lookups", () => {
  it("withholds a missing regional VM price and restores the quote at the selected region’s rate", async () => {
    const terms = { customer: "", agreement: "Public retail", discountPct: 0, discountCommitments: false };
    // Deliberately return both USD meters, even for Canada East where neither applies.
    const central = { ...compute, currencyCode: "USD" };
    const east = { ...central, armRegionName: "eastus", location: "East US", retailPrice: 0.30, unitPrice: 0.30 };
    const price = async (region: string) => {
      const draft = { ...input("vm", { hours: "100" }, region), quantity: "2" };
      const batch = readBatch({ currency: "USD", drafts: [draft] });
      return compare(await quoteBatch(batch, async () => answer([central, east])), terms, "USD");
    };

    const known = await price("canadacentral");
    expect(known.scenarios[0].monthly).toBe(50);
    const missing = await price("canadaeast");
    expect(missing.lines[0].state.error).toBeTruthy();
    expect(missing.lines[0].scenarios[0].monthly).toBeNull();
    expect(missing.scenarios[0].monthly).toBeNull();
    expect(quoteProblem(missing, "payg")).toBeTruthy();
    const recovered = await price("eastus");
    expect(recovered.scenarios[0].monthly).toBe(60);
    expect(quoteProblem(recovered, "payg")).toBe("");
  });

  it("uses exact regional aliases for AKS and storage, preferring a primary rate when present", async () => {
    const plane = { ...compute, serviceName: "Azure Kubernetes Service", productName: "Azure Kubernetes Service",
      meterName: "Standard Uptime SLA", isPrimaryMeterRegion: false, retailPrice: 0.1 };
    const lrs = { ...premium, productName: "General Block Blob v2", skuName: "Hot LRS", unitOfMeasure: "1 GB/Month",
      meterName: "Hot LRS Data Stored", isPrimaryMeterRegion: false, retailPrice: 0.02 };
    const batch = readBatch({ currency: "CAD", drafts: [input("aks"), input("blob"), disk] });
    const states = await quoteBatch(batch, async () => answer([compute, plane, lrs, premium,
      { ...premium, isPrimaryMeterRegion: false, retailPrice: 10 }, { ...lrs, armRegionName: "eastus" },
      { ...plane, currencyCode: "USD" }]));
    expect(states.map((s) => s.quote?.parts.map((p) => p.payg))).toEqual([[547.5, 73], [20], [25]]);
  });

  it("applies monthly allowances once across identical meters and multiple requests, prorated by usage", async () => {
    const rate = { ...compute, serviceName: "Bandwidth", productName: "Rtn Preference: MGN", skuName: "Standard",
      meterName: "Standard Data Transfer Out", isPrimaryMeterRegion: false, retailPrice: 0, unitOfMeasure: "1 GB" };
    const traffic = async (gb: number, region = "canadacentral", price = 0.087) => {
      const batch = readBatch({ currency: "CAD", drafts: [input("network", { traffic: String(gb) }, region)] });
      const initial = { ...rate, armRegionName: region };
      return (await quoteBatch(batch, async () => answer([initial, { ...initial, retailPrice: price, tierMinimumUnits: 100 }])))[0];
    };
    const terms = { customer: "", agreement: "EA", discountPct: 10, discountCommitments: false };
    const a = await traffic(80);
    const b = await traffic(40);
    const result = compare([a, b, await traffic(80, "eastus")], terms, "CAD");
    expect(result.scenarios[0].list).toBeCloseTo(1.74);
    expect(result.scenarios[0].monthly).toBeCloseTo(1.566);
    expect(result.lines[0].scenarios[0].list).toBeCloseTo(1.16);
    expect(result.lines[1].state.quote?.parts[0].payg).toBeCloseTo(0.58);
    expect(result.lines[2].scenarios[0].list).toBe(0);
    expect(a.quote?.parts[0].payg).toBe(0);
    expect(compare([a, await traffic(40, "canadacentral", 0.1)], terms, "CAD").scenarios[0].monthly).toBeNull();
  });

  it("resolves Canadian dollar rates for Windows Web Apps and Analytics Logs shared by East US", async () => {
    const web = { ...compute, serviceName: "Azure App Service", productName: "Azure App Service Basic Plan",
      meterName: "B1 App", skuName: "B1", isPrimaryMeterRegion: false, armRegionName: "eastus", retailPrice: 0.107362 };
    const logs = { ...web, serviceName: "Log Analytics", productName: "Log Analytics", meterName: "Analytics Logs Data Ingestion",
      skuName: "Analytics Logs", unitOfMeasure: "1 GB", retailPrice: 0 };
    const batch = readBatch({ currency: "CAD", drafts: [
      input("app", { os: "Windows", sku: "B1" }, "eastus"), input("monitor", {}, "eastus"),
    ] });
    const [app, monitor] = await quoteBatch(batch, async () => answer([web, logs, { ...logs, retailPrice: 3.29245, tierMinimumUnits: 5 }]));
    expect(app.quote?.parts[0].payg).toBeCloseTo(0.107362 * 730);
    expect(monitor.quote?.parts[0].payg).toBeCloseTo(3.29245 * 145);
  });

  it("accepts an exact regional Key Vault alias and still prefers the matching primary meter", async () => {
    const draft = input("catalog", { service: "Key Vault", product: "Key Vault", sku: "Standard",
      meter: "Operations", unit: "10K", usage: "100" });
    const batch = readBatch({ currency: "CAD", drafts: [draft] });
    const alias = { ...compute, serviceName: "Key Vault", productName: "Key Vault", meterName: "Operations",
      unitOfMeasure: "10K", skuName: "Standard", armSkuName: "", isPrimaryMeterRegion: false, retailPrice: 0.042945 };
    const unrelated = [{ ...alias, armRegionName: "eastus" }, { ...alias, skuName: "Premium", retailPrice: 1 }];
    const [missing] = await quoteBatch(batch, async () => answer(unrelated));
    expect(missing.quote).toBeUndefined();
    const [shared] = await quoteBatch(batch, async () => answer([alias, ...unrelated]));
    expect(shared.quote?.parts[0].payg).toBeCloseTo(4.2945);
    const [primary] = await quoteBatch(batch, async () => answer([alias, { ...alias, isPrimaryMeterRegion: true, retailPrice: 0.05 }]));
    expect(primary.quote?.parts[0].payg).toBeCloseTo(5);
  });

  it("shares retail requests while pricing each quantity separately and preserving the oldest source", async () => {
    const calls: PriceQuery[] = [];
    const attached = input("vm", { osDisk: disk.values.sku });
    const batch = readBatch({ currency: "CAD", drafts: [attached, { ...vm, quantity: "3" }, disk] });
    const states = await quoteBatch(batch, async (query) => {
      calls.push(query);
      return query.filter?.includes("Storage") ? answer([premium], "stale", older) : answer([compute], "cache");
    });
    expect(calls).toHaveLength(2);
    for (const query of calls) {
      expect(query.currency).toBe("CAD");
      expect(query.filter).toContain("armRegionName eq 'canadacentral'");
    }
    expect(calls.some((q) => q.filter?.includes("armSkuName eq 'Standard_D4s_v5'"))).toBe(true);
    expect(calls.some((q) => q.filter?.includes("productName eq 'Premium SSD Managed Disks'"))).toBe(true);
    expect(states.map((state) => state.quote?.parts.map((p) => p.payg))).toEqual([[182.5, 25], [547.5], [25]]);
    expect(states[0].quote).toMatchObject({ currency: "CAD", source: "stale", fetchedAt: older });
    expect(states[1].quote).toMatchObject({ currency: "CAD", source: "cache", fetchedAt });
  });

  it("rejects expired, future, foreign, non-primary and mismatched rows even if the API returns them", async () => {
    const invalid: Partial<RetailItem>[] = [
      { effectiveEndDate: "2000-01-01" }, { effectiveStartDate: "2999-01-01" }, { effectiveEndDate: "invalid" },
      { currencyCode: "USD" }, { armRegionName: "canadaeast" }, { armSkuName: "Standard_D2s_v5" },
      { serviceName: "Another service" }, { isPrimaryMeterRegion: false }, { retailPrice: -1 },
      { unitOfMeasure: "1 Day" }, { type: "DevTestConsumption" }, { retailPrice: Number.NaN },
    ];
    const rows = invalid.map((changes) => ({ ...compute, ...changes }));
    const batch = readBatch({ currency: "CAD", drafts: [vm] });
    const [unavailable] = await quoteBatch(batch, async () => answer(rows));
    expect(unavailable.error).toBeTruthy();
    expect(unavailable.quote).toBeUndefined();
    const [matched] = await quoteBatch(batch, async () => answer([...rows, compute]));
    expect(matched.quote?.parts[0].payg).toBe(182.5);
    expect(matched.quote?.source).toBe("live");
  });

  it("isolates lookup failures, avoids partial attached-disk quotes and masks internal details", async () => {
    const drafts = [disk, vm, input("vm", { osDisk: disk.values.sku }), input("vm", { sku: "Standard_D8s_v5" })];
    const states = await quoteBatch(readBatch({ drafts, currency: "CAD" }), async ({ filter }) => {
      if (filter?.includes("Storage")) throw new Error("internal database detail");
      return answer([compute]);
    });
    expect(states.map((s) => !!s.quote)).toEqual([false, true, false, false]);
    expect(states[0].error).toBeTruthy();
    expect(states[2].error).toBe(states[0].error);
    expect(states[3].error).toContain("Standard_D8s_v5");
    expect(JSON.stringify(states)).not.toContain("internal database detail");
  });

  it("quotes global meters in published units and escapes apostrophes in retail filters", async () => {
    const product = "Team's custom tier";
    const custom = input("catalog", { service: "Key Vault", product, sku: "Standard",
      meter: "Operations", unit: "10K", usage: "3" }, "global");
    const global = { ...compute, armRegionName: "Global", location: "Global", serviceName: "Key Vault",
      productName: product, meterName: "Operations", skuName: "Standard", armSkuName: "", unitOfMeasure: "10K" };
    let request = "";
    const [state] = await quoteBatch(readBatch({ drafts: [custom], currency: "CAD" }), async ({ filter }) => {
      request = filter ?? "";
      return answer([global, { ...global, armRegionName: "eastus", retailPrice: 12 }, { ...global, unitOfMeasure: "1K" }]);
    });
    expect(request).toContain("productName eq 'Team''s custom tier'");
    expect(request).toContain("armRegionName eq 'Global'");
    expect(state.quote?.parts[0].payg).toBe(0.75);
  });
});

describe("calculator quote endpoint", () => {
  const currentUser: auth.SessionUser = {
    id: "u1", username: "test", role: "member", email: "", displayName: "", emailVerified: false,
    platformAdmin: false, orgId: "active-org", orgName: "Org", orgSlug: "active", orgRole: "member", orgKind: "partner",
  };
  const payload = JSON.stringify({ drafts: [vm], currency: "CAD", orgId: "other-org" });

  function request(body: BodyInit, headers: Record<string, string> = {}) {
    const init: RequestInit & { duplex: "half" } = {
      method: "POST", body, duplex: "half",
      headers: { "sec-fetch-site": "same-origin", "content-type": "application/json; charset=UTF-8", ...headers },
    };
    return new Request("https://example.test/api/calculator/quote", init);
  }

  beforeEach(() => {
    vi.spyOn(auth, "userFromRequest").mockResolvedValue(currentUser);
    vi.spyOn(auth, "rateLimit").mockResolvedValue(true);
    vi.spyOn(azure, "queryPrices").mockResolvedValue(answer([compute]));
  });
  afterEach(() => vi.restoreAllMocks());

  it("requires a same-origin request, a session, an active organization and available quota", async () => {
    expect((await POST(request(payload, { "sec-fetch-site": "cross-site" }))).status).toBe(403);
    expect(auth.userFromRequest).not.toHaveBeenCalled();
    vi.mocked(auth.userFromRequest).mockResolvedValueOnce(null).mockResolvedValueOnce({ ...currentUser, orgId: null });
    expect((await POST(request(payload))).status).toBe(401);
    expect((await POST(request(payload))).status).toBe(403);
    expect(auth.rateLimit).not.toHaveBeenCalled();
    vi.mocked(auth.rateLimit).mockResolvedValueOnce(false);
    expect((await POST(request(payload))).status).toBe(429);
    expect(auth.rateLimit).toHaveBeenCalledWith("retail:quote:u1", 20, 60);
    expect(azure.queryPrices).not.toHaveBeenCalled();
  });

  it("prices exclusively in the authenticated organization and never allows shared response caching", async () => {
    const scopes: string[] = [];
    vi.mocked(azure.queryPrices).mockImplementation(async () => {
      scopes.push(orgId());
      return answer([compute]);
    });
    const response = await POST(request(payload.padEnd(64_000)));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(scopes).toEqual(["active-org"]);
    expect(await response.json()).toMatchObject({ results: [{ quote: { currency: "CAD" } }] });
  });

  it("bypasses cached retail prices only for an explicit manual refresh", async () => {
    const force = vi.spyOn(azure, "withLivePrices");
    expect((await POST(request(payload))).status).toBe(200);
    expect(force).not.toHaveBeenCalled();
    const refreshed = JSON.stringify({ drafts: [vm], currency: "CAD", refresh: true });
    expect((await POST(request(refreshed))).status).toBe(200);
    expect(force).toHaveBeenCalledOnce();
  });

  it("stops reading at the byte limit with missing or incorrect content length", async () => {
    for (const declared of [null, "10"]) {
      const cancel = vi.fn();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("é".repeat(32_000)));
          controller.enqueue(new Uint8Array([32]));
        },
        cancel,
      });
      const response = await POST(request(body, declared ? { "content-length": declared } : {}));
      expect(response.status).toBe(413);
      expect(cancel).toHaveBeenCalledOnce();
    }
    expect((await POST(request(payload, { "content-length": "64001" }))).status).toBe(413);
    expect(azure.queryPrices).not.toHaveBeenCalled();
  });

  it("refuses unsupported encodings, damaged JSON and invalid UTF-8", async () => {
    expect((await POST(request(payload, { "content-type": "text/plain" }))).status).toBe(415);
    expect((await POST(request(payload, { "content-encoding": "gzip" }))).status).toBe(415);
    expect((await POST(request(payload, { "content-length": "2" }))).status).toBe(400);
    expect((await POST(request("{"))).status).toBe(400);
    expect((await POST(request(new Uint8Array([0xff])))).status).toBe(400);
    expect(azure.queryPrices).not.toHaveBeenCalled();
  });

  it("keeps internal errors out of the response", async () => {
    vi.mocked(auth.userFromRequest).mockRejectedValueOnce(new SyntaxError("internal session details"));
    const response = await POST(request(payload));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("internal session details");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
});
