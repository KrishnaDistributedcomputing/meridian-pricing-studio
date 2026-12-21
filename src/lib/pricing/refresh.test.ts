import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "../auth";
import * as azure from "../azure/client";
import * as resolver from "../azure/resolve";
import * as db from "../db";
import * as rbac from "../rbac";
import { checkSheetPrices, cloneSheet, sanitizeDocument, saveSheet } from "../sheets";
import { runInOrg } from "../tenant";
import { costSheet } from "./engine";
import { type BomLine, type EstimateDocument } from "./types";
import { logicalQuantity, withLogicalQuantity } from "./workload";

const user: SessionUser = {
  id: "u1", username: "test", role: "member", email: "", displayName: "", emailVerified: false,
  platformAdmin: false, orgId: "org1", orgName: "Org", orgSlug: "org1", orgRole: "member", orgKind: "partner",
};

function stored(items: BomLine[]) {
  const original = sanitizeDocument({ items });
  let document = JSON.stringify(original);
  vi.spyOn(rbac, "sheetRbacPredicates").mockResolvedValue(null);
  vi.spyOn(db, "sql").mockImplementation(async (query, params) => {
    if (query.startsWith("insert into sheets")) document = String(params?.[3]);
    if (query.startsWith("update sheets")) document = String(params?.[1]);
    return [{ document, permission: "owner", created_at: 0, updated_at: 0, revision: "101" }];
  });
  return original;
}

const review = () => runInOrg("org1", () => checkSheetPrices("sheet", user.id));
const save = (doc: EstimateDocument) => runInOrg("org1", () => saveSheet("sheet", user.id, doc, "101"));
const clone = () => runInOrg("org1", () => cloneSheet("sheet", user, { region: "eastus", currency: "CAD" }));
afterEach(() => vi.restoreAllMocks());

describe("workload quantities on refresh and clone", () => {
  it.each([0, 3])("keeps %i copies of Blob capacity on refresh and currency conversion", async copies => {
    vi.spyOn(azure, "queryPrices").mockImplementation(async ({ currency }) => {
      const item: azure.RetailItem = {
        serviceName: "Storage", serviceFamily: "Storage", productName: "General Block Blob v2",
        skuName: "Hot LRS", meterName: "Hot LRS Data Stored", meterId: "hot", type: "Consumption",
        armRegionName: "eastus", location: "US East", unitOfMeasure: "1 GB/Month", currencyCode: currency,
        retailPrice: currency === "USD" ? 0.02 : 0.03, unitPrice: 0.02, tierMinimumUnits: 0,
      };
      return { items: [item], source: "live", fetchedAt: new Date().toISOString() };
    });
    const original = await resolver.quoteDrafts([
      { kind: "storage", region: "eastus", access: "Hot", redundancy: "LRS", gb: 1000 },
    ], "USD");
    const doc = stored([withLogicalQuantity(original.lines[0], copies)]);
    expect(costSheet(doc).monthly).toBeCloseTo(copies * 20);
    const preview = (await review())!;
    expect(preview.kept).toEqual({});
    expect(costSheet(preview.document).monthly).toBeCloseTo(copies * 20);
    await save(preview.document);
    const copy = (await clone())!.sheet.document;
    expect(copy.items[0].quantity).toBe(copies);
    expect(copy.items[0].pricedCurrency).toBe("CAD");
    expect(costSheet(copy).monthly).toBeCloseTo(copies * 30);
  });

  it.each([true, false])("preserves nodes, disks and Redis instances through two refreshes and a clone (dedicated HA %s)", async dedicated => {
    vi.spyOn(azure, "queryPrices").mockImplementation(async ({ filter, currency }) => {
      const item = (name: string, sku: string, rate: number, unit = "1 Hour"): azure.RetailItem => ({
        meterName: name, skuName: sku, currencyCode: currency, retailPrice: rate, unitPrice: rate, type: "Consumption",
        unitOfMeasure: unit, serviceFamily: "Databases", tierMinimumUnits: 0,
        serviceName: sku === "B10" ? "Redis Cache" : name,
        productName: sku === "B10" ? "Azure Managed Redis - Balanced" : name,
        location: "US East", armRegionName: "eastus", meterId: name,
      });
      const items = filter?.includes("Cassandra") ? [
        item("Cassandra Compute", "D32s_v4", 1), item("Cassandra Storage", "D32s_v4", 0.01, "1 GB/Month"),
      ] : filter?.includes("Redis") ? [
        item("B10 Shard", "B10", 0.25), ...(dedicated ? [item("B10 High Availability", "B10", 0.45)] : []),
      ] : [item("Linux", "D2s_v5", currency === "USD" ? 1 : 1.35)];
      return { items, source: "live", fetchedAt: new Date().toISOString() };
    });
    const initial = await resolver.quoteDrafts([
      { kind: "cassandra", sku: "Standard_D32s_v4", quantity: 3, disksPerNode: 2, diskGb: 100 },
      { kind: "redis", region: "eastus", sku: "B10", ha: true, quantity: 1 },
    ], "USD");
    const doc = stored(initial.lines);
    const multiplier = dedicated ? 1 : 2;
    for (const [nodes, instances] of [[3, 1], [5, 3]]) {
      if (nodes !== 3) {
        doc.items = [withLogicalQuantity(doc.items[0], nodes), withLogicalQuantity(doc.items[1], instances)];
        await save(doc);
      }
      const expected = nodes * (730 + 2) + instances * 730 * (dedicated ? 0.45 : 0.5);
      expect(costSheet(doc).monthly).toBeCloseTo(expected);
      for (let pass = 0; pass < 2; pass++) {
        const preview = await review();
        expect(preview?.kept).toEqual({});
        expect(preview?.changes).toEqual([]);
        const applied = (await save(preview!.document))!.document;
        expect(applied.items.map(logicalQuantity)).toEqual([nodes, instances]);
        expect(applied.items[0].components.map(c => c.quantity)).toEqual([nodes, 2 * nodes]);
        expect(applied.items[1].quantity).toBe(instances * multiplier);
        expect(costSheet(applied).monthly).toBeCloseTo(expected);
      }
    }
    const copy = (await clone())!.sheet.document;
    expect(copy.items.map(logicalQuantity)).toEqual([5, 3]);
    expect(copy.items.map(line => [line.region, line.pricedCurrency])).toEqual([["eastus", "CAD"], ["eastus", "CAD"]]);
    expect(copy.items[0].components.map(c => c.quantity)).toEqual([5, 10]);
    expect(copy.items[1].quantity).toBe(3 * multiplier);
    expect(costSheet(copy).monthly).toBeCloseTo(costSheet(doc).monthly);
  });
});

describe("applying partial price checks", () => {
  const tags = { owner: "Data", environment: "shared", costCenter: "IT45", teamSplit: [{ team: "App", pct: 25 }] };
  function item(id: string, payg: number): BomLine {
    return sanitizeDocument({ items: [{
      id, serviceName: "VM", kind: "vm", sku: "D2", draft: { kind: "vm", sku: "D2" }, role: id,
      quantity: 1, hoursPerMonth: 730, priceSource: "live", prices: { standard: { unit: "month", payg } },
    }] }).items[0];
  }
  const quote = (lines: BomLine[]): resolver.QuoteResult => ({ lines, warnings: [], unitsPerUsd: 1, fxSource: "identity" });

  it("saves a 310 subtotal with the original tags, IDs and untouched failed row", async () => {
    const original = stored(sanitizeDocument({ items: [item("a", 100), item("b", 200)].map(line => ({ ...line, ...tags })) }).items);
    vi.spyOn(resolver, "quoteDrafts").mockResolvedValue(quote([
      item("x", 110), { ...item("y", 0), priceSource: "unpriced" },
    ]));
    const preview = (await review())!;
    expect(preview.kept).toEqual({ 1: "No matching Azure rate" });
    expect(preview.changes).toMatchObject([{ id: "a", before: 100, after: 110 }]);
    const applied = (await save(preview.document))!.document;
    expect(costSheet(applied).monthly).toBe(310);
    expect(applied.items[0]).toMatchObject({ id: "a", ...tags });
    expect(applied.items[1]).toEqual(original.items[1]);
  });

  it("applies zero and upfront-only rates as real quotes, clearing missing or wrong-currency prices on a clone", async () => {
    const reserved = (id: string, ri1: number): BomLine => ({
      ...item(id, 200), model: "ri-1", riBilling: "upfront", prices: { standard: { unit: "month", payg: 200, ri1 } },
    });
    stored([item("a", 100), reserved("b", 2500)]);
    vi.spyOn(resolver, "quoteDrafts")
      .mockResolvedValueOnce(quote([item("x", 0), reserved("y", 1800)]))
      .mockResolvedValueOnce(quote([item("x", 500)]));
    const preview = (await review())!;
    expect(preview.kept).toEqual({});
    expect(preview.changes).toHaveLength(2);
    const applied = (await save(preview.document))!.document;
    expect(costSheet(applied)).toMatchObject({ unpricedCount: 0, monthly: 0, upfront: 1800 });
    const copy = (await clone())!.sheet.document;
    expect(costSheet(copy)).toMatchObject({ unpricedCount: 2, monthly: 0, upfront: 0 });
    for (const line of copy.items) {
      expect(line.pricedCurrency).toBe("CAD");
      expect(line.prices.standard).toEqual({ unit: "month" });
    }
  });
});
