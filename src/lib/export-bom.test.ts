import { describe, expect, it } from "vitest";
import { sheetToCsv } from "./export-bom";
import { blankDocument, emptyPrices, type BomLine } from "./pricing/types";

function line(overrides: Partial<BomLine> = {}): BomLine {
  return {
    id: "app", role: "App tier", serviceName: "Azure App Service", serviceFamily: "Compute",
    kind: "meter", region: "canadacentral", group: "App", sku: "P1 v3",
    quantity: 2, hoursPerMonth: 730, model: "payg", riBilling: "monthly", hybridBenefit: null,
    prices: { standard: { unit: "month", payg: 100, ri1: 1200 } }, components: [],
    priceSource: "live", pricedCurrency: "CAD", pricedAt: null,
    notes: "", spec: "", draft: {}, ...overrides,
  };
}

describe("BOM CSV", () => {
  it("reports support-only sheets and never labels a missing conversion as zero", () => {
    const doc = blankDocument({ currency: "CAD", supportPlan: "standard", fxSource: "unavailable" });
    const missing = sheetToCsv(doc);
    expect(missing).toContain("Support / month,Exchange rate unavailable. Excluded from totals.");
    expect(missing).toContain("Unpriced lines excluded from totals,1");
    const priced = sheetToCsv({ ...doc, fxSource: "live", unitsPerUsd: 1.35 });
    expect(priced).toContain("Support / month,135");
    expect(priced).toContain("Annual recurring excluding upfront,1620");
    expect(priced).toContain("3-year total including renewals,4860");
  });

  it("identifies savings plan commitment hours separately from runtime hours", () => {
    const csv = sheetToCsv(blankDocument({ currency: "CAD", items: [
      line({ model: "sp-1", hoursPerMonth: 260, prices: { standard: { unit: "hour", payg: 0.4, sp1: 0.3 } } }),
    ] }));
    expect(csv).toContain(",2,260,0,438,5256,");
    expect(csv).toContain("Savings plan billed for 730 hours per month.");
  });
  it("exports numeric list and net totals with one discount and converted support", () => {
    const document = blankDocument({
      currency: "CAD", unitsPerUsd: 1.35, supportPlan: "standard", eaDiscountPct: 35,
      clientName: "Example, Inc.", projectName: "Pilot",
      items: [line(), line({ id: "reserved", quantity: 1, model: "ri-1", riBilling: "upfront" })],
    });
    const rows = sheetToCsv(document).split("\r\n");
    expect(rows[0]).toBe("Role,Service,Family,Group,Region,SKU,Qty,Hours,Upfront,Monthly,Annual,Model,Spec,Notes");
    expect(rows[1].split(",").slice(8, 11)).toEqual(["0", "130", "1560"]);
    expect(rows[2].split(",").slice(8, 11)).toEqual(["780", "0", "0"]);
    expect(rows.slice(4, 10)).toEqual([
      "List monthly,200", "List upfront,1200", "Enterprise discount %,35",
      "Support / month,135", "Net monthly,265", "Net upfront,780",
    ]);
    expect(rows.slice(11, 14)).toEqual(["Currency,CAD", 'Client,"Example, Inc."', "Project,Pilot"]);
  });

  it("distinguishes a missing rate from a zero rate and retains architecture metadata", () => {
    const document = blankDocument({
      currency: "CAD", architectureId: "private-app",
      items: [
        line({ architectureRole: "App Service P1v3 Linux", owner: "Team", costCenter: "C1", environment: "production" }),
        line({ id: "missing", prices: emptyPrices(), notes: "Check region." }),
        line({ id: "free", prices: { standard: { unit: "hour", payg: 0 } } }),
      ],
    });
    const rows = sheetToCsv(document).split("\r\n");
    expect(rows[0]).toContain("Architecture ID,Component,Owner,Cost centre,Environment,Primary WAF pillar,CAF focus,Price source");
    expect(rows[1]).toContain(",Team,C1,production,");
    expect(rows[1]).not.toContain("Outside design");
    expect(rows[2].split(",").slice(8, 11)).toEqual(["", "", ""]);
    expect(rows[2]).toContain("Check region. Price unavailable. Excluded from totals.");
    expect(rows[2].endsWith(",unpriced")).toBe(true);
    expect(rows[3].split(",").slice(8, 11)).toEqual(["0", "0", "0"]);
    expect(rows).toContain("Net monthly,200");
    expect(rows).toContain("Unpriced lines excluded from totals,1");
  });

  it("leaves user formulas as text and marks missing rates in an ordinary sheet", () => {
    const csv = sheetToCsv(blankDocument({
      currency: "CAD", items: [line({ role: "=2+2", priceSource: "unpriced", notes: "@test" })],
    }));
    expect(csv).toContain("\r\n'=2+2,");
    expect(csv).toContain(",'@test Price unavailable. Excluded from totals.");
    expect(csv).toContain("Unpriced lines excluded from totals,1");
  });
});
