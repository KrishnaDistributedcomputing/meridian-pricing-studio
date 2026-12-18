import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { GUIDES, guideFor } from "./guides";
import { describeModel, meterKey, serviceModels, toMeterRow, type RetailLike } from "./model";

const base: RetailLike = {
  serviceName: "Virtual Machines", serviceFamily: "Compute", productName: "Virtual Machines Dsv5 Series", skuName: "D4s v5",
  meterName: "D4s v5", unitOfMeasure: "1 Hour", type: "Consumption", tierMinimumUnits: 0, retailPrice: 0.192, armRegionName: "eastus",
};

describe("pricing context model", () => {
  it("reads purchase options, units, tiers and free allowances from price-list items", () => {
    const items: RetailLike[] = [
      { ...base, savingsPlan: [{ term: "1 Year", retailPrice: 0.15 }, { term: "3 Years", retailPrice: 0.11 }] },
      { ...base, type: "Reservation", reservationTerm: "3 Years", retailPrice: 3000 },
      { ...base, type: "Reservation", reservationTerm: "1 Year", retailPrice: 1200 },
      { ...base, type: "DevTestConsumption", retailPrice: 0.1 },
      { ...base, skuName: "D4s v5 Spot", meterName: "D4s v5 Spot", retailPrice: 0.03 },
      { ...base, serviceName: "Functions", serviceFamily: "Compute", productName: "Functions", skuName: "Standard", meterName: "Total Executions", unitOfMeasure: "10", retailPrice: 0, armRegionName: "" },
      { ...base, serviceName: "Functions", serviceFamily: "Compute", productName: "Functions", skuName: "Standard", meterName: "Total Executions", unitOfMeasure: "10", tierMinimumUnits: 100000, retailPrice: 0.000002, armRegionName: "" },
    ];
    const rows = items.map(toMeterRow).filter((row) => row !== null);
    expect(rows).toHaveLength(7);
    const [functions, vms] = serviceModels(rows);
    expect(vms.serviceName).toBe("Virtual Machines");
    expect(vms.pricing).toEqual({ payAsYouGo: true, devTest: true, reservationTerms: ["1 Year", "3 Years"], savingsPlan: true, spot: true, lowPriority: false, tiered: false, freeAllowance: false });
    expect(vms.units).toEqual([{ unit: "1 Hour", meters: 5 }]);
    expect(vms.regional).toBe(true);
    expect(functions.pricing.tiered).toBe(true);
    expect(functions.pricing.freeAllowance).toBe(true);
    expect(functions.regional).toBe(false);
    const text = describeModel(vms).join(" ");
    expect(text).toContain("Billed per 1 Hour");
    expect(text).toContain("reservations (1 year, 3 years)");
    expect(text).toContain("Spot");
    expect(describeModel(functions).join(" ")).toContain("free monthly allowance");
  });

  it("rejects unusable items and gives each price point a stable key", () => {
    expect(toMeterRow({ ...base, serviceName: "" })).toBeNull();
    expect(toMeterRow({ ...base, retailPrice: Number.NaN })).toBeNull();
    const a = toMeterRow(base)!;
    const b = toMeterRow({ ...base, retailPrice: 0.2 })!;
    expect(meterKey(a)).toBe(meterKey(b));
    expect(meterKey(a)).not.toBe(meterKey(toMeterRow({ ...base, tierMinimumUnits: 10 })!));
  });

  it("has a written guide for the main services, found by their price-list names", () => {
    expect(GUIDES.length).toBeGreaterThanOrEqual(80);
    expect(guideFor("virtual machines")?.title).toBe("Virtual Machines");
    expect(guideFor("Foundry Models")?.discounts).toContain("reservation");
    const names = GUIDES.flatMap((guide) => guide.names.map((name) => name.toLowerCase()));
    expect(new Set(names).size).toBe(names.length);
    for (const guide of GUIDES) {
      expect(guide.billedBy.length, guide.title).toBeGreaterThan(0);
      expect(guide.tips.length, guide.title).toBeGreaterThan(0);
      expect(guide.docs).toMatch(/^https:\/\/azure\.microsoft\.com\/pricing\/details\/[a-z0-9/-]+\/$/);
    }
  });

  it("creates the pricing schema in its own database and drops a build's rows with it", async () => {
    const db = new PGlite();
    await db.exec(await readFile("db/pricing-migrations/001_pricing_context.sql", "utf8"));
    await db.query("insert into pc_builds (id, status) values ('b1', 'current')");
    await db.query(
      `insert into pc_meters (build_id, service_name, service_family, product_name, sku_name, meter_name, unit, price_type, retail_usd)
       values ('b1', 'Storage', 'Storage', 'Blob', 'Hot LRS', 'Data Stored', '1 GB/Month', 'Consumption', 0.018)`,
    );
    await db.query(
      `insert into pc_services (build_id, service_name, service_family, meter_count, product_count, sku_count, units, pricing, regional)
       values ('b1', 'Storage', 'Storage', 1, 1, 1, '[]', '{}', true)`,
    );
    await expect(db.query("insert into pc_builds (id, status) values ('b2', 'bogus')")).rejects.toThrow();
    await db.query("delete from pc_builds where id = 'b1'");
    const left = await db.query<{ n: number }>("select (select count(*) from pc_meters) + (select count(*) from pc_services) as n");
    expect(Number(left.rows[0].n)).toBe(0);
    await db.close();
  });
});

describe("unitLabel", () => {
  it("says what a bare count unit counts and leaves named units alone", async () => {
    const { unitLabel } = await import("./model");
    expect(unitLabel("10")).toBe("10 units");
    expect(unitLabel("10K")).toBe("10K units");
    expect(unitLabel("1 GB/Month")).toBe("1 GB/Month");
  });
});
