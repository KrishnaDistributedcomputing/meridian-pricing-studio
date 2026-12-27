import { afterEach, describe, expect, it, vi } from "vitest";
import * as retail from "@/lib/azure/resolve";
import { billingBasis } from "@/lib/pricing/basis";
import { costSheet } from "@/lib/pricing/engine";
import { CURRENCIES, type CurrencyCode, type BomLine, type PriceBook, type PriceSource } from "@/lib/pricing/types";
import { costModels } from "./catalog";
import { priceModel, validValues } from "./pricing";
import { workloadReview } from "./review";

const model = costModels.find(m => m.id === "serverless-api")!;
const values = model.inputs.map(i => i.initial);

function meter(priceSource: PriceSource = "live", rate = 0.015, minutes = 1, code: CurrencyCode = "USD") {
  vi.spyOn(retail, "quoteDrafts").mockImplementation(async drafts => ({
    fxSource: "identity", unitsPerUsd: 1, warnings: [],
    lines: drafts.map((draft, index): BomLine => ({
      id: Math.random().toString(), draft, role: String(draft.role), region: String(draft.region), serviceName: "Service", kind: "meter",
      priceSource: index === 1 ? priceSource : "live", pricedCurrency: code,
      group: "Test", notes: "", serviceFamily: "Compute", sku: null, riBilling: "monthly", hybridBenefit: null,
      pricedAt: new Date(Date.now() - (index + minutes) * 60000).toISOString(),
      prices: { standard: { unit: "hour", payg: rate } }, quantity: Number(draft.quantity ?? 1),
      hoursPerMonth: 730, model: "payg", components: [], spec: "Description",
    })),
  }));
}
afterEach(() => vi.restoreAllMocks());

describe("public quote reconciliation", () => {
  it("accepts only valid, bounded steps and includes deployment assumptions for every workload", () => {
    for (const model of costModels) {
      const inputs = model.inputs.map(i => i.initial);
      expect(validValues(model, inputs)).toBe(true);
      for (const bad of [[], null, [...inputs, 2], [-1, ...inputs.slice(1)], inputs.map(String), inputs.map(x => x + 0.5)]) {
        expect(validValues(model, bad)).toBe(false);
      }
      expect(Object.values(workloadReview(model.id)).every(text => text.length > 40)).toBe(true);
    }
    expect(validValues(model, [5, 1, 1, 1, 450, 10])).toBe(false);
  });
  it("binds reviewed quotes to quantities and charges while retaining the original server-side roles", async () => {
    meter();
    const { quote, document } = await priceModel(model, values, "API launch");
    expect(quote.monthly).toBe(costSheet(document).monthly);
    expect(document.name).toBe("API launch");
    expect(document.items[0]).toMatchObject({ role: "API Management Consumption (10M calls)", architectureRole: "API Management Consumption" });
    const starter = await priceModel(model, [5, 1, 1, 1, 400, 10]);
    expect(starter.document.items[0]).toMatchObject({ role: "API Management Consumption (1M calls)", architectureRole: "API Management Consumption" });
    expect(starter.quote.fingerprint).not.toBe(quote.fingerprint);
    expect(quote.pricedAt).toBe(document.items.at(-1)?.pricedAt);
    meter("cache", 0.015, 5);
    const repeated = await priceModel(model, values, "Same charges");
    expect(repeated.quote.source).toBe("cache");
    expect(repeated.quote.fingerprint).toBe(quote.fingerprint);
    expect((await priceModel(model, [6, ...values.slice(1)])).quote.fingerprint).not.toBe(quote.fingerprint);
    meter("live", 0.025);
    expect((await priceModel(model, values)).quote.fingerprint).not.toBe(quote.fingerprint);
  });
  it.each(CURRENCIES)("keeps %s consistent across verification, formulas and the saved sheet", async currency => {
    meter("live",0.024,1,currency);
    const {document,quote} = await priceModel(model,values,"Review",currency);
    expect(document.currency).toBe(currency);
    expect(quote.currency).toBe(currency);
    expect(document.items.every(item=>item.pricedCurrency===currency)).toBe(true);
    expect(quote.lines.every(line=>line.usage.includes(currency==="USD" ? "$" : currency))).toBe(true);
    expect(quote.monthly).toBe(costSheet(document).monthly);
    expect(quote.monthly).toBeGreaterThan(0);
  });
  it("rejects USD meter rows for another billing currency", async () => {
    meter();
    await expect(priceModel(model, values, model.title, "CAD")).rejects.toThrow(/retail prices/);
  });
  it.each(["stale", "unpriced", "snapshot", "reference"] as const)("refuses a mixed quote with a %s line", async source => {
    meter(source);
    await expect(priceModel(model, values)).rejects.toThrow(/retail prices/);
  });
  it("shows the arithmetic behind free allowances, tier breaks and commitments", () => {
    const basis = (book: PriceBook, model: BomLine["model"] = "payg", quantity = 1) =>
      billingBasis({ model, quantity, hoursPerMonth: 730, components: [], kind: "meter", prices: { standard: book } } as unknown as BomLine,
        { currency: "USD", hybridBenefit: false, devTest: false });
    expect(basis({ unit: "usage", tiers: [{ minimum: 0, price: 0 }, { minimum: 5, price: 2.3 }], usage: 50 }))
      .toBe("5 × $0 + 45 × $2.3");
    expect(basis({ unit: "hour", ri3: 4800 }, "ri-3", 4)).toBe("4 × $4,800 ÷ 36 months");
    expect(basis({ unit: "hour", payg: 6, sp1: 4 }, "sp-1", 2)).toBe("2 × 730 committed h × $4/h");
  });
});
