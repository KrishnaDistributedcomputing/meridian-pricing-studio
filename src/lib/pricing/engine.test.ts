import { describe, expect, it } from "vitest";
import { costBook, costLine, costSheet, sheetWithModel, tieredCost } from "./engine";
import { blankDocument, emptyBook, emptyPrices, type BomComponent, type BomLine, type PriceSet } from "./types";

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

describe("component pricing and incomplete quotes", () => {
  const disk: BomComponent = {
    id: "disk", label: "P30", serviceName: "Storage", spec: "P30 LRS",
    prices: { standard: { unit: "month", payg: 135 } },
    quantity: 2, hoursPerMonth: 730, model: "payg", riBilling: "monthly", followParent: false,
  };

  it.each(["aks", "disk", "bandwidth", "cassandra"])("prices a %s bundle from its components", (kind) => {
    const line = vmLine({ kind, prices: emptyPrices(), components: [disk] });
    expect(costLine(line, blankDocument())).toMatchObject({ monthly: 270, unpriced: false });
    expect(costLine({ ...line, components: [] }, blankDocument()).unpriced).toBe(true);
  });

  it("requires the VM's own compute rate even with priced disks", () => {
    const vm = vmLine({ prices: emptyPrices(), components: [disk] });
    const cost = costSheet(blankDocument({ items: [vm] }));
    expect(cost).toMatchObject({ unpricedCount: 1, monthly: 0, byFamily: [], savingsVsPaygPct: null });
    expect(cost.lines[0]).toMatchObject({ unpriced: true, savingsPct: null });
  });

  it("excludes a partially quoted line from the list, net, upfront, and PAYG totals", () => {
    const complete = vmLine({ quantity: 1 });
    const missing = vmLine({
      id: "missing", model: "ri-1", riBilling: "upfront",
      components: [disk, { ...disk, id: "missing-disk", prices: emptyPrices() }],
    });
    const doc = blankDocument({ eaDiscountPct: 10, items: [complete, missing] });
    const cost = costSheet(doc);
    const quoted = costSheet({ ...doc, items: [complete] });
    expect(cost).toMatchObject({ ...quoted, unpricedCount: 1, savingsVsPaygPct: null, lines: [quoted.lines[0], {
      unpriced: true, monthly: 0, upfront: 0, paygMonthly: 0, savingsPct: null,
    }] });
    expect(costLine({ ...complete, priceSource: "unpriced" }, doc).unpriced).toBe(true);
  });

  it("keeps a free AKS fee distinct from a missing node reservation", () => {
    const node = { ...disk, id: "node", followParent: true, prices: { standard: { unit: "hour" as const, payg: 0.2 } } };
    const fee = { ...disk, id: "fee", prices: { standard: { unit: "hour" as const, payg: 0 } } };
    const pool = vmLine({ kind: "aks", prices: emptyPrices(), components: [node, disk, fee] });
    const doc = blankDocument({ items: [pool] });
    expect(costLine(pool, doc)).toMatchObject({ monthly: 562, unpriced: false });
    expect(costLine({ ...pool, model: "ri-3" }, doc).unpriced).toBe(true);
    expect(sheetWithModel(doc, "ri-3").items[0].model).toBe("payg");
  });

  it("does not apply an AHB-only reservation when Hybrid Benefit is off", () => {
    const line = vmLine({ prices: { standard: { unit: "hour", payg: 0.4 }, ahb: { unit: "hour", ri1: 1000 } }, components: [disk] });
    const doc = blankDocument({ items: [line] });
    expect(sheetWithModel(doc, "ri-1").items[0].model).toBe("payg");
    expect(costLine({ ...line, model: "ri-1" }, doc).unpriced).toBe(true);
    expect(sheetWithModel({ ...doc, hybridBenefit: true }, "ri-1").items[0].model).toBe("ri-1");
  });

  it("only switches a commitment when every dependent meter has a rate", () => {
    const dependent = { ...disk, followParent: true };
    const doc = blankDocument({ items: [vmLine({ components: [dependent] })] });
    expect(sheetWithModel(doc, "ri-3").items[0].model).toBe("payg");
    const rated = { ...dependent, prices: { standard: { ...dependent.prices.standard, ri3: 3600 } } };
    const changed = sheetWithModel(blankDocument({ items: [vmLine({ components: [rated] })] }), "ri-3");
    expect(changed.items[0].model).toBe("ri-3");
    expect(costSheet(changed).monthly).toBeCloseTo((2221 + 3600) * 2 / 36);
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
    expect(cost.savingsVsPaygPct).toBeCloseTo(1 - 1157 / 12 / (730 * 0.214), 6);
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

describe("commitment quote integrity", () => {
  const disk: BomComponent = {
    id: "data", serviceName: "Storage", label: "Disk", spec: "P10", quantity: 1, hoursPerMonth: 730,
    prices: { standard: { unit: "month", payg: 10 } }, model: "payg", riBilling: "monthly", followParent: false,
  };

  it.each([true, false])("flags missing selected VM reservation even when PAYG is known (disk %s)", async withDisk => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { QuoteView } = await import("../../components/quote");
    const vm = vmLine({
      quantity: 1, model: "ri-3", prices: { standard: { unit: "hour", payg: 0.214 } },
      components: withDisk ? [disk] : [],
    });
    const document = blankDocument({ items: [vm] });
    expect(costSheet(document)).toMatchObject({
      monthly: 0, unpricedCount: 1, savingsVsPaygPct: null, lines: [{ missingCompute: true, savingsPct: null }],
    });
    const html = renderToStaticMarkup(QuoteView({ document, shareNote: "Read-only quote" }));
    expect(html).toContain("Monthly subtotal · incomplete");
    expect(html).toContain("VM compute rate unavailable");
    expect(html).not.toContain("Commitment savings");
    const valid = vmLine({ ...vm, prices: { standard: { ...vm.prices.standard, ri3: 3600 } } });
    expect(costLine(valid, document)).toMatchObject({ monthly: withDisk ? 110 : 100, unpriced: false });
  });

  it("keeps the same savings on mixed reservations and PAYG regardless of billing cadence", () => {
    const items = [vmLine({ id: "reserved", quantity: 1, model: "ri-1", components: [disk] }), vmLine({ id: "usage" })];
    const monthly = costSheet(blankDocument({ items, eaDiscountPct: 15 }));
    const upfront = costSheet(blankDocument({ items: [{ ...items[0], riBilling: "upfront" }, items[1]], eaDiscountPct: 15 }));
    expect(upfront.savingsVsPaygPct).toBeCloseTo(1 - (1157 / 12 + 10 + 2 * 730 * 0.214) / (3 * 730 * 0.214 + 10));
    expect(upfront.savingsVsPaygPct).toBe(monthly.savingsVsPaygPct);
    expect(upfront.upfront).toBeCloseTo(1157 * 0.85);
    expect(upfront.tco3y).toBeCloseTo(monthly.tco3y);
  });

  it("suppresses savings for a missing PAYG baseline even if other lines and disks have rates", () => {
    const first = vmLine({ model: "ri-3", components: [disk], prices: { standard: { unit: "hour", ri3: 2221 } } });
    const cost = costSheet(blankDocument({ items: [first, vmLine({ id: "other" })] }));
    expect(cost.savingsVsPaygPct).toBeNull();
    expect(cost.lines[0]).toMatchObject({ unpriced: false, savingsPct: null });
    expect(cost.monthly).toBeCloseTo(2221 * 2 / 36 + 10 + 2 * 730 * 0.214);
  });
});
