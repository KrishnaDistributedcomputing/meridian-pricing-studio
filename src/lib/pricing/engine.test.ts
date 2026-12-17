import { describe, expect, it } from "vitest";
import { costBook, costLine, costSheet, sheetWithModel, tieredCost } from "./engine";
import { blankDocument, emptyBook, type BomLine, type PriceSet } from "./types";

function vmLine(overrides: Partial<BomLine> = {}): BomLine {
  const prices: PriceSet = {
    standard: {
      unit: "hour",
      payg: 0.214,
      sp1: 0.1456484,
      sp3: 0.0976054,
      low: 0.0428,
      ri1: 1157,
      ri3: 2221,
    },
    ahb: {
      unit: "hour",
      payg: 0.214,
      sp1: 0.1456484,
      ri1: 1157,
      ri3: 2221,
    },
  };
  return {
    id: "line-1",
    kind: "vm",
    serviceName: "Virtual Machines",
    serviceFamily: "Compute",
    role: "App tier",
    group: "Compute",
    notes: "",
    region: "canadacentral",
    quantity: 2,
    hoursPerMonth: 730,
    model: "payg",
    riBilling: "monthly",
    hybridBenefit: null,
    spec: "",
    sku: "Standard_D4s_v5",
    prices,
    components: [],
    pricedCurrency: "USD",
    priceSource: "live",
    pricedAt: null,
    draft: {},
    ...overrides,
  };
}

describe("tiered meters", () => {
  it("prices progressive brackets and leaves units below the first tier free", () => {
    const tiers = [
      { minimum: 0, price: 0 },
      { minimum: 100, price: 0.087 },
      { minimum: 10240, price: 0.083 },
      { minimum: 51200, price: 0.07 },
    ];
    expect(tieredCost(50, tiers)).toBe(0);
    const expected = 10140 * 0.087 + 4760 * 0.083;
    expect(tieredCost(15000, tiers)).toBeCloseTo(expected, 8);
  });
});

describe("consumption, reservations, and savings plans", () => {
  it("multiplies retail price by hours and quantity", () => {
    const raw = costBook(emptyBook(), "payg", 730, 1, "monthly");
    expect(raw.unpriced).toBe(true);
    const priced = costBook({ unit: "hour", payg: 0.214 }, "payg", 730, 2, "monthly");
    expect(priced.listMonthly).toBeCloseTo(0.214 * 730 * 2, 8);
    expect(priced.listUpfront).toBe(0);
  });

  it("amortizes a 1-year reservation monthly and hourly, and keeps the upfront commitment", () => {
    const monthly = costBook({ unit: "hour", payg: 0.214, ri1: 1157 }, "ri-1", 730, 1, "monthly");
    expect(monthly.listUpfront).toBe(0);
    expect(monthly.listMonthly).toBeCloseTo(1157 / 12, 8);
    expect(monthly.amortizedMonthly).toBeCloseTo(1157 / 12, 8);
    const upfront = costBook({ unit: "hour", payg: 0.214, ri1: 1157 }, "ri-1", 730, 2, "upfront");
    expect(upfront.listUpfront).toBeCloseTo(2314, 8);
    expect(upfront.listMonthly).toBe(0);
    expect(upfront.amortizedMonthly).toBeCloseTo(2314 / 12, 8);
  });

  it("amortizes a 3-year reservation over 36 months and 26,280 hours", () => {
    const raw = costBook({ unit: "hour", ri3: 2221, payg: 0.214 }, "ri-3", 730, 1, "monthly");
    expect(raw.listMonthly).toBeCloseTo(2221 / 36, 8);
    expect(2221 / 26280).toBeCloseTo(2221 / (24 * 365 * 3), 8);
  });

  it("prices savings plans from the hourly savings-plan rate", () => {
    const raw = costBook({ unit: "hour", payg: 0.214, sp1: 0.1456484 }, "sp-1", 730, 2, "monthly");
    expect(raw.listMonthly).toBeCloseTo(0.1456484 * 730 * 2, 6);
    const payg = 0.214 * 730 * 2;
    expect((payg - raw.listMonthly) / payg).toBeGreaterThan(0.3);
  });

  it("does not double-count Hybrid Benefit and Dev/Test", () => {
    const line = vmLine({
      prices: {
        standard: { unit: "hour", payg: 0.398 },
        ahb: { unit: "hour", payg: 0.214 },
        devtest: { unit: "hour", payg: 0.214 },
      },
      hybridBenefit: true,
      quantity: 1,
    });
    const both = costLine(line, { eaDiscountPct: 0, devTest: true, hybridBenefit: true });
    const ahbOnly = costLine(line, { eaDiscountPct: 0, devTest: false, hybridBenefit: true });
    expect(both.listMonthly).toBeCloseTo(0.214 * 730, 6);
    expect(both.listMonthly).toBeCloseTo(ahbOnly.listMonthly, 6);
  });

  it("applies an EA discount to usage but not the support plan", () => {
    const doc = blankDocument({
      eaDiscountPct: 15,
      supportPlan: "standard",
      currency: "USD",
      unitsPerUsd: 1,
      items: [vmLine({ quantity: 1, model: "payg" })],
    });
    const cost = costSheet(doc);
    const list = 0.214 * 730;
    expect(cost.listMonthly).toBeCloseTo(list, 6);
    expect(cost.eaSavingsMonthly).toBeCloseTo(list * 0.15, 6);
    expect(cost.supportMonthly).toBe(100);
    expect(cost.monthly).toBeCloseTo(list * 0.85 + 100, 6);
  });

  it("counts three upfront renewals of a 1-year reservation in the 3-year total", () => {
    const doc = blankDocument({
      items: [vmLine({ quantity: 1, model: "ri-1", riBilling: "upfront" })],
    });
    const cost = costSheet(doc);
    expect(cost.upfront).toBeCloseTo(1157, 6);
    expect(cost.monthly).toBe(0);
    expect(cost.tco3y).toBeCloseTo(1157 * 3, 6);
  });

  it("switches a cloned sheet onto savings-plan rates when they exist", () => {
    const doc = blankDocument({ items: [vmLine()] });
    const moved = sheetWithModel(doc, "sp-3");
    const cost = costSheet(moved);
    expect(moved.items[0].model).toBe("sp-3");
    expect(cost.listMonthly).toBeCloseTo(0.0976054 * 730 * 2, 4);
  });

  it("prices a day-based meter from hours", () => {
    const raw = costBook({ unit: "day", payg: 1 }, "payg", 730, 1, "monthly");
    expect(raw.listMonthly).toBeCloseTo(730 / 24, 8);
  });
});
