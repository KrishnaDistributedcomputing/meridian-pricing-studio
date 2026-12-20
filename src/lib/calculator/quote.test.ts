import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/calculator/quote/route";
import * as auth from "../auth";
import * as azure from "../azure/client";
import { orgId } from "../tenant";
import type { PriceQuery, RetailItem } from "../azure/client";
import { newDraft, SERVICES } from "../calculator-builder";
import { quoteBatch, readBatch } from "./quote";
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
