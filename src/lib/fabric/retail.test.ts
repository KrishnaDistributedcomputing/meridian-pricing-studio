import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/fabric/route";
import * as activity from "@/lib/activity";
import * as auth from "@/lib/auth";
import * as azure from "@/lib/azure/client";
import { quoteDrafts } from "@/lib/azure/resolve";
import * as db from "@/lib/db";
import { costSheet } from "@/lib/pricing/engine";
import * as rbac from "@/lib/rbac";
import * as sheets from "@/lib/sheets";
import { orgId, runInOrg } from "@/lib/tenant";
import { calculateFabric, FABRIC_REGIONS, incompleteFabricMessage, limits, missingFabricRates, pilot, type FabricRates } from "./engine";
import { fabricCsv } from "./csv";
import { fabricDocument, fabricRates } from "./retail";

const user: auth.SessionUser = {
  id: "u1", username: "test", role: "member", email: "", displayName: "", emailVerified: false,
  platformAdmin: false, orgId: "org1", orgName: "Org", orgSlug: "org1", orgRole: "member", orgKind: "partner",
};
const url = "https://example.test/api/fabric";
const region = pilot.region;
const pricedAt = new Date().toISOString();
const expected: FabricRates = {
  region, source: "cache", pricedAt, payg: 0.2, ri1: 1042, ri3: 3126, spark: 0.2,
  hot: 0.025, cool: 0.0138, cold: 0.005, cache: 0.24, hotDr: 0.045, coolDr: 0.041, coldDr: 0.0095,
};

function meter(meterName: string, retailPrice: number, reservationTerm?: string): azure.RetailItem {
  const storage = meterName.endsWith("Data Stored");
  return {
    armRegionName: region, location: "CA Central", serviceName: "Microsoft Fabric", serviceFamily: "Data",
    productName: storage ? "OneLake" : reservationTerm ? "Fabric Capacity Reservation" : "Fabric Capacity",
    meterId: meterName, meterName, skuName: meterName, currencyCode: "USD", unitPrice: retailPrice,
    retailPrice, tierMinimumUnits: 0, unitOfMeasure: storage ? "1 GB/Month" : "1 Hour", reservationTerm,
    type: reservationTerm ? "Reservation" : "Consumption",
  };
}

const items = [
  meter("Compute Pool Capacity Usage CU", 0.2), meter("Fabric Capacity CU", 1042, "1 Year"),
  meter("Fabric Capacity CU", 3126, "3 Years"), meter("autoscale for Spark Capacity Usage CU", 0.2),
  meter("OneLake Storage Hot Data Stored", 0.025), meter("OneLake Storage Cool Data Stored", 0.0138),
  meter("OneLake Storage Cold Data Stored", 0.005), meter("OneLake Cache Data Stored", 0.24),
  meter("OneLake BCDR Storage Hot Data Stored", 0.045), meter("Onelake BCDR Storage Cool Data Stored", 0.041),
  meter("Onelake BCDR Storage Cold Data Stored", 0.0095), meter("Power BI OD On-Demand Usage CU", 0.6),
];
const live = { items, fetchedAt: pricedAt, source: "live" as const };
const save = { name: "Pilot", input: pilot, expected };
function post(body: unknown, origin = "https://example.test") {
  return POST(new Request(url, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) }));
}

describe("Microsoft Fabric prices and private sheets", () => {
  beforeEach(() => {
    vi.spyOn(azure, "queryPrices").mockResolvedValue(live);
    vi.spyOn(azure, "withLivePrices");
    vi.spyOn(auth, "rateLimit").mockResolvedValue(true);
    vi.spyOn(auth, "userFromRequest").mockResolvedValue(user);
    vi.spyOn(rbac, "checkPermission").mockImplementation(async () => orgId() === user.orgId);
    vi.spyOn(activity, "recordActivity").mockResolvedValue();
    vi.spyOn(sheets, "createShareLink");
    vi.spyOn(sheets, "createSheet").mockImplementation(async (_, document) => ({
      id: "saved", name: document.name, permission: "owner", owner: user.username, createdAt: "", updatedAt: "", revision: "1", document,
    }));
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("uses local retail meters and keeps reviewed CAD prices through refresh, export and save", async () => {
    for (const query of ["&currency=XYZ", "&currency=CAD&currency=USD", "&currency="]) {
      expect((await GET(new Request(url + "?region=" + region + query))).status).toBe(400);
    }
    expect(azure.queryPrices).not.toHaveBeenCalled();
    vi.mocked(azure.queryPrices).mockImplementation(async ({ filter, currency }) => {
      if (filter?.includes("Virtual Machines")) {
        return { ...live, items: [{
          ...meter("D2s v5", currency === "USD" ? 1 : 1.37),
          serviceName:"Virtual Machines", productName:"Virtual Machines Dsv5 Series", currencyCode:currency,
          armRegionName:"eastus", armSkuName:"Standard_D2s_v5",
        }] };
      }
      // The local CU price deliberately differs from USD multiplied by the FX ratio.
      return { ...live, items:[...items, ...items.map(row=>({
        ...row, currencyCode:"CAD", retailPrice:row.meterName==="Compute Pool Capacity Usage CU" ? 0.31 : row.retailPrice,
      }))] };
    });
    const input = { ...pilot, currency:"CAD" as const, pro:19.18, extra:13.7 };
    const {rates} = await (await GET(new Request(url + "?region=" + region + "&currency=CAD"))).json();
    expect(rates).toMatchObject({ currency:"CAD", unitsPerUsd:1.37, payg:0.31 });
    expect(azure.queryPrices).toHaveBeenCalledWith(expect.objectContaining({currency:"CAD",filter:expect.stringContaining("Microsoft Fabric")}));
    const refresh = await post({region, currency:"CAD", refresh:true});
    expect((await refresh.json()).rates).toEqual(rates);
    expect(fabricCsv(input,rates)).toContain("Monthly (CAD)");
    expect(() => calculateFabric(input,expected)).toThrow(/currency/);
    expect((await post({...save,input})).status).toBe(409);
    expect(sheets.createSheet).not.toHaveBeenCalled();
    expect((await post({...save,input,expected:rates})).status).toBe(201);
    const doc = fabricDocument(input,rates,"CAD pilot");
    expect(doc.currency).toBe("CAD");
    expect(doc.items.every(item=>item.pricedCurrency==="CAD")).toBe(true);
    expect(costSheet(doc).monthly).toBeCloseTo(4*176*0.31 + 500*0.025 + 10*19.18 + 13.7);
  });

  it("allows only fixed regional filters and uses fresh retail prices for explicit refreshes", async () => {
    for (const query of ["", "?region=other", "?region=eastus&region=eastus", "?region=eastus&filter=custom"]) {
      expect((await GET(new Request(url + query))).status).toBe(400);
    }
    expect(azure.queryPrices).not.toHaveBeenCalled();
    vi.mocked(azure.queryPrices).mockResolvedValueOnce({ ...live, source: "cache" });
    expect(await (await GET(new Request(url + "?region=" + region))).json()).toEqual({ rates: expected });
    expect(azure.queryPrices).toHaveBeenCalledWith({
      filter: "serviceName eq 'Microsoft Fabric' and armRegionName eq 'canadacentral'",
      currency: "USD", maxPages: 2, ttlMs: 21_600_000,
    });
    expect(azure.withLivePrices).not.toHaveBeenCalled();
    const refreshed = await post({ region, refresh: true });
    expect(await refreshed.json()).toEqual({ rates: { ...expected, source: "live" } });
    expect(azure.withLivePrices).toHaveBeenCalledOnce();
    expect(auth.userFromRequest).not.toHaveBeenCalled();
  });

  it("queries the exact selected region for every offered Azure region", async () => {
    for (const selected of FABRIC_REGIONS) {
      vi.mocked(azure.queryPrices).mockResolvedValueOnce({...live, items:items.map(item=>({...item,armRegionName:selected}))});
      const response = await GET(new Request(url+"?region="+selected));
      expect(response.status).toBe(200);
      expect((await response.json()).rates.region).toBe(selected);
      expect(azure.queryPrices).toHaveBeenLastCalledWith(expect.objectContaining({
        filter:"serviceName eq 'Microsoft Fabric' and armRegionName eq '"+selected+"'",
      }));
    }
    expect((await GET(new Request(url+"?region=global"))).status).toBe(400);
    expect(azure.queryPrices).toHaveBeenCalledTimes(FABRIC_REGIONS.length);
  });

  it("shows missing meters without a fallback and distinguishes a transient lookup failure", async () => {
    const selected = "japaneast";
    for (const response of [
      await GET(new Request(url+"?region="+selected)),
      await post({refresh:true,region:selected}),
    ]) {
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ region:selected,code:"incomplete_meters",error:incompleteFabricMessage(selected) });
    }
    vi.mocked(azure.queryPrices).mockRejectedValueOnce(new Error("Transient problem"));
    expect((await GET(new Request(url+"?region="+selected))).status).toBe(503);
    expect(azure.queryPrices).toHaveBeenCalledTimes(3);
  });

  it("persists regional capacity and storage without relabeling a quote from another location", async () => {
    const selected = "japaneast";
    const input = {...pilot,region:selected};
    const pool = {...live,items:items.map(item=>({...item,armRegionName:selected}))};
    vi.mocked(azure.queryPrices).mockResolvedValue(pool);
    expect((await post({...save,input})).status).toBe(409);
    expect(sheets.createSheet).not.toHaveBeenCalled();
    expect((await post({...save,input,expected:{...expected,region:selected}})).status).toBe(201);
    const document = vi.mocked(sheets.createSheet).mock.calls[0][1];
    expect(document.defaultRegion).toBe(selected);
    expect(document.items.filter(item=>item.kind==="meter").every(item=>item.region===selected)).toBe(true);
  });

  it("prices and saves a PAYG estimate without unrelated rates but blocks every unpriced option", async () => {
    const partial = [items[0],items[4],items[8],items[3],items[3]];
    vi.mocked(azure.queryPrices).mockResolvedValue({...live,items:partial});
    const response = await GET(new Request(url+"?region="+region));
    expect(response.status).toBe(200);
    const {rates} = await response.json() as {rates:FabricRates};
    expect(rates).toMatchObject({ payg:.2, hot:.025, hotDr:.045, ri1:null, ri3:null, cache:null, spark:null });
    expect(missingFabricRates(rates,pilot)).toEqual([]);
    expect(calculateFabric(pilot,rates).alternatives).toMatchObject({"ri-1":null,"ri-3":null});
    for (const patch of [{plan:"ri-1"},{plan:"ri-3"},{cache:1},{spark:1},{cool:1},{cold:2}] as const) {
      const input = {...pilot,...patch};
      expect(missingFabricRates(rates,input)).toHaveLength(1);
      expect(()=>calculateFabric(input,rates)).toThrow(/Missing Fabric price/);
      expect((await post({...save,input,expected:rates})).status).toBe(409);
    }
    expect(sheets.createSheet).not.toHaveBeenCalled();
    expect((await post({...save,expected:rates})).status).toBe(201);
    expect(costSheet(vi.mocked(sheets.createSheet).mock.calls[0][1]).monthly).toBeCloseTo(293.3);
    expect((await post({...save,expected:rates,input:{...pilot,bcdr:true}})).status).toBe(201);
    expect(costSheet(vi.mocked(sheets.createSheet).mock.calls[1][1]).monthly).toBeCloseTo(303.3);
  });

  it("requires a renewed review when a selected regional rate disappears during save", async () => {
    vi.mocked(azure.queryPrices).mockResolvedValue({...live,items:items.filter(i=>!i.meterName.includes("BCDR"))});
    const changed = await post({...save,input:{...pilot,bcdr:true}});
    expect(changed.status).toBe(409);
    const {rates} = await changed.json();
    expect(missingFabricRates(rates,{...pilot,bcdr:true})).toEqual(["hot BCDR"]);
    expect(missingFabricRates(rates,pilot)).toEqual([]);
    expect(sheets.createSheet).not.toHaveBeenCalled();
    expect((await post({...save,expected:{...rates,hotDr:0}})).status).toBe(400);
  });

  it("rejects incomplete, stale, wrong-unit, conflicting and cached-on-refresh responses", async () => {
    for (const bad of [
      { ...live, source: "stale" as const }, { ...live, source: "cache" as const },
      { ...live, items: items.slice(1) }, { ...live, items: [...items, meter("Compute Pool Capacity Usage CU", 9)] },
      { ...live, items: [{ ...items[0], unitOfMeasure: "1 Day" }, ...items.slice(1)] },
    ]) {
      vi.mocked(azure.queryPrices).mockResolvedValueOnce(bad);
      expect((await post(save)).status).toBe(503);
    }
    expect(sheets.createSheet).not.toHaveBeenCalled();
  });

  it("requires same-origin, bounded input, a signed-in member, permission and quota", async () => {
    expect((await post(save, "https://other.test")).status).toBe(403);
    expect((await post({ ...save, name: "X".repeat(8200) })).status).toBe(413);
    expect((await post({ ...save, input: { ...pilot, unknownRate: 10 } })).status).toBe(400);
    vi.mocked(auth.userFromRequest).mockResolvedValueOnce(null);
    expect((await post(save)).status).toBe(401);
    vi.mocked(rbac.checkPermission).mockResolvedValueOnce(false);
    expect((await post(save)).status).toBe(403);
    vi.mocked(auth.rateLimit).mockResolvedValue(false);
    expect((await post(save)).status).toBe(429);
    expect((await post({ region, refresh: true })).status).toBe(429);
    expect(azure.queryPrices).not.toHaveBeenCalled();
    expect(sheets.createSheet).not.toHaveBeenCalled();
  });

  it("rejects a partial seat budget before any live lookup and accepts zero when covered", async () => {
    const input = { ...pilot, cu: 64, pro: 0 };
    expect(() => fabricDocument(input, expected, "Partial")).toThrow("Power BI Pro seat price");
    const response = await post({ ...save, input });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("Power BI Pro seat price");
    expect(azure.queryPrices).not.toHaveBeenCalled();
    expect(sheets.createSheet).not.toHaveBeenCalled();
    expect((await post({ ...save, input: { ...input, coveredAuthors: 2 } })).status).toBe(201);
    expect(sheets.createSheet).toHaveBeenCalledOnce();
  });

  it("rechecks selected rates before saving and never publishes a link as a side effect", async () => {
    const changed = await post({ ...save, expected: { ...expected, payg: 0.12 } });
    expect(changed.status).toBe(409);
    expect((await changed.json()).rates).toEqual({ ...expected, source: "live" });
    expect(sheets.createSheet).not.toHaveBeenCalled();
    const success = await post({ ...save, expected: { ...expected, ri3: 1 } });
    expect(success.status).toBe(201);
    expect(await success.json()).toEqual({ sheetId: "saved" });
    expect(azure.withLivePrices).toHaveBeenCalledTimes(2);
    expect(sheets.createSheet).toHaveBeenCalledOnce();
    const saved = vi.mocked(sheets.createSheet).mock.calls[0][1];
    expect(costSheet(saved).monthly).toBeCloseTo(293.3);
    expect(saved.items.map(item => item.priceSource)).toEqual(["live", "live", "snapshot"]);
    expect(sheets.createShareLink).not.toHaveBeenCalled();
  });

  it("saves large-capacity assumptions and unconfirmed recovery eligibility with the quote", () => {
    const input = {...pilot,region:"francesouth",cu:8192,bcdr:true};
    const rates = {...expected,region:input.region};
    const document = fabricDocument(input,rates,"Estimate only");
    expect(document.notes).toContain("Power BI only");
    expect(document.notes).toContain("Verify F8192 availability");
    expect(document.notes).toContain("BCDR price comparison only");
    expect(costSheet(document).monthly).toBeCloseTo(calculateFabric(input,rates).monthly);
  });

  it("applies the sheet discount only to Azure usage and preserves fixed seat and external budgets", () => {
    const document = fabricDocument({ ...pilot, extra: 50 }, expected, "Mixed billing");
    const cost = costSheet({ ...document, eaDiscountPct: 35 });
    const usage = 4 * 176 * 0.20 + 500 * 0.025;
    expect(cost.lines.slice(-2).map(line => line.monthly)).toEqual([140, 50]);
    expect(cost.listMonthly).toBeCloseTo(usage + 190);
    expect(cost.eaSavingsMonthly).toBeCloseTo(usage * 0.35);
    expect(cost.monthly).toBeCloseTo(usage * 0.65 + 190);
    expect(cost.annual).toBeCloseTo((usage * 0.65 + 190) * 12);
  });

  it("preserves all line amounts and reprice inputs for large storage, zero paid seats and reservations", async () => {
    const rates = await fabricRates(region);
    for (const plan of ["payg", "ri-1", "ri-3"] as const) {
      const input = { ...pilot, ...limits, plan, cu: 64, bcdr: true };
      const document = fabricDocument(input, rates, "Full estimate");
      const cost = costSheet(document);
      const quote = calculateFabric(input, rates);
      expect(cost.monthly).toBeCloseTo(quote.monthly);
      expect(cost.annual).toBeCloseTo(quote.annual);
      expect(cost.paygMonthly).toBeCloseTo(quote.monthly - quote.pool + quote.alternatives.payg);
      expect(document.items.find(item => item.role === "Power BI Pro")?.quantity).toBe(0);
      const meters = document.items.filter(item => item.kind === "meter");
      const refreshed = await quoteDrafts(meters.map(item => item.draft), "USD");
      expect(refreshed.lines).toHaveLength(6);
      const updated = costSheet({ ...document, items: refreshed.lines });
      expect(updated.monthly).toBeCloseTo(quote.monthly - input.extra);
      expect(updated.paygMonthly).toBeCloseTo(cost.paygMonthly - input.extra);
    }
  });

  it("saves the unrounded rates for a quote that lands on a half cent", () => {
    const input = { ...pilot, cu: 2, hours: 324, hot: 3, coveredAuthors: 2, coveredViewers: 8 };
    const result = costSheet(fabricDocument(input, expected, "Half-cent quote"));
    expect(result.monthly).toBeCloseTo(129.675, 10);
    expect(result.annual).toBeCloseTo(1556.10, 10);
    expect(result.lines[1].monthly).toBeCloseTo(.075, 10);
  });

  it("requires the same-region hourly pool for a refreshed Fabric reservation", async () => {
    const draft = fabricDocument({ ...pilot, plan: "ri-1" }, expected, "RI").items[0].draft;
    vi.mocked(azure.queryPrices).mockResolvedValueOnce(live).mockResolvedValueOnce({
      ...live, items: [{ ...items[0], armRegionName: "eastus" }, items[3]],
    });
    const refreshed = await quoteDrafts([draft], "USD");
    expect(refreshed.lines[0].priceSource).toBe("unpriced");
    expect(azure.queryPrices).toHaveBeenLastCalledWith(expect.objectContaining({
      filter: expect.stringContaining("meterName eq 'Compute Pool Capacity Usage CU'"),
    }));
  });
});

describe("Fabric assumptions in sheet copies", () => {
  const original = fabricDocument({ ...pilot, extra: 25 }, expected, "Fabric");
  // Move the licences between metered rows, as a sheet editor might.
  [original.items[1], original.items[2]] = [original.items[2], original.items[1]];

  beforeEach(() => {
    let document = JSON.stringify(original);
    vi.spyOn(rbac, "sheetRbacPredicates").mockResolvedValue(null);
    vi.spyOn(db, "sql").mockImplementation(async (query, params) => {
      if (query.startsWith("insert into sheets")) {
        document = String(params?.[3]);
        return [];
      }
      return [{ document, permission: "owner", created_at: 0, updated_at: 0 }];
    });
    vi.spyOn(azure, "queryPrices").mockImplementation(async ({ filter, currency }) => {
      if (filter?.includes("Virtual Machines")) {
        return { ...live, items: [{
          ...meter("D2s v5", currency === "USD" ? 1 : 1.37),
          serviceName: "Virtual Machines", productName: "Virtual Machines Dsv5 Series", currencyCode: currency,
          armRegionName: "eastus", armSkuName: "Standard_D2s_v5",
        }] };
      }
      return { ...live, items: items.map(row => ({ ...row, currencyCode: currency })) };
    });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("keeps original assumptions in order on refresh and on a region-only copy", async () => {
    const review = await runInOrg("org1", () => sheets.checkSheetPrices("original", user.id));
    expect(review?.kept).toEqual({ 1: "Fixed Fabric budget assumption", 3: "Fixed Fabric budget assumption" });
    const clone = await runInOrg("org1", () => sheets.cloneSheet("original", user, { region: "eastus" }));
    const lines = clone!.sheet.document.items;
    expect(lines.map(line => line.id)).toEqual(original.items.map(line => line.id));
    expect(lines.map(line => line.region)).toEqual(["eastus", "global", "eastus", "global"]);
    for (const i of [1, 3]) expect(lines[i]).toEqual(original.items[i]);
    expect(vi.mocked(azure.queryPrices).mock.calls.every(([query]) => query.filter?.includes("Microsoft Fabric"))).toBe(true);
  });

  it("converts fixed budget rates once or declines to save a mislabeled copy without FX", async () => {
    const cad = await runInOrg("org1", () => sheets.cloneSheet("original", user, { currency: "CAD" }));
    const line = cad!.sheet.document.items[1];
    expect(line).toMatchObject({ pricedCurrency: "CAD", priceSource: "snapshot", quantity: 10 });
    expect(line.prices.standard.payg).toBeCloseTo(14 * 1.37);
    expect(cad!.sheet.document.items[3].prices.standard.payg).toBeCloseTo(25 * 1.37);
    const usd = await runInOrg("org1", () => sheets.cloneSheet("cad", user, { currency: "USD" }));
    expect(usd!.sheet.document.items[1].prices.standard.payg).toBe(14);
    vi.mocked(azure.queryPrices).mockResolvedValue({ ...live, items: [] });
    await expect(runInOrg("org1", () => sheets.cloneSheet("usd", user, { currency: "CAD" }))).rejects.toMatchObject({ status: 409 });
    expect(vi.mocked(db.sql).mock.calls.filter(([sql]) => sql.startsWith("insert into sheets"))).toHaveLength(2);
  });
});
