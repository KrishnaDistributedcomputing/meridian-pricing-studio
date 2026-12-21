import { describe, expect, it } from "vitest";
import { forecast } from "../finops/forecast";
import { defaultPlan, DEFAULT_ROI } from "../finops/plan";
import { growthProjection } from "../growth";
import { roiInputsFrom, roiProjection } from "../roi";
import { costSheet } from "./engine";
import { upfrontTerms } from "./renewals";
import { blankDocument, type BomLine, type PricingModel } from "./types";

const inputs = roiInputsFrom({ ...DEFAULT_ROI, overlapMonths: 0, discountPct: 0 });
function prepaid(model: PricingModel): BomLine {
  return {
    id: model, kind: "vm", serviceName: "Virtual Machines", serviceFamily: "Compute", role: "App", group: "Web", notes: "",
    region: "eastus", quantity: 1, hoursPerMonth: 730, model, riBilling: "upfront", hybridBenefit: false, spec: "", sku: null,
    prices: { standard: { unit: "hour", payg: 0.214, ri1: 1157, ri3: 2221, rim: 100 } },
    components: [], pricedCurrency: "USD", priceSource: "live", pricedAt: null, draft: {},
  };
}

describe("term-aware reservation payments", () => {
  it.each([
    ["ri-1", [1157, 3471, 5785]], ["ri-3", [2221, 2221, 4442]], ["ri-1m", [1200, 3600, 6000]],
  ] as const)("reconciles forecast, growth and ROI at years one, three and five for %s", (model, expected) => {
    const doc = blankDocument({ items: [prepaid(model)] });
    const cost = costSheet(doc);
    const schedule = upfrontTerms(cost);
    const budget = forecast(doc, cost, { ...defaultPlan(), horizonMonths: 60 });
    const growth = growthProjection(cost.monthly, 0, cost.upfront, schedule);
    const roi = roiProjection(cost.monthly, cost.upfront, inputs, 0, schedule);
    expect(cost.tco3y).toBe(expected[1]);
    expect([11, 35, 59].map(m => budget.months[m].cumulative)).toEqual(expected);
    expect(growth.map(row => row.cumulative)).toEqual(expected);
    expect(roi.years.map(row => row.moveTotal)).toEqual(expected);
    if (model === "ri-3") {
      expect(budget.months[35].upfront).toBe(0);
      expect(budget.months[36].upfront).toBe(2221);
    }
  });

  it("discounts each renewal at the start of its own term, leaving one-time charges alone", () => {
    const cost = costSheet(blankDocument({ items: [prepaid("ri-1")] }));
    const roi = roiProjection(0, cost.upfront, { ...inputs, discountPct: 10, oneTimeCost: 500 }, 0, upfrontTerms(cost));
    const pv = 1157 * (1 + 1 / 1.1 + 1 / 1.1 ** 2 + 1 / 1.1 ** 3 + 1 / 1.1 ** 4);
    expect(roi.years[0].npv).toBe(-1657);
    expect(roi.years[2].npv).toBeCloseTo(-pv - 500, 7);
    expect(roi.sensitivity.low).toBeCloseTo(-pv * 0.8 - 500, 7);
    expect(roi.sensitivity.high).toBeCloseTo(-pv * 1.2 - 500, 7);
    expect(roi.azureRunMonthly).toBeCloseTo(1157 / 12);
    expect(roiProjection(0, 1157, inputs).years[2].moveTotal).toBe(1157);
    expect(growthProjection(0, 0, 1157)[2].cumulative).toBe(1157);
  });

  it("keeps a component's own renewal term when its parent has a different commitment", () => {
    const vm = prepaid("ri-3");
    vm.components = [{ ...prepaid("ri-1"), label: "Storage", followParent: false }];
    const doc = blankDocument({ items: [vm], eaDiscountPct: 10 });
    const cost = costSheet(doc);
    const terms = upfrontTerms(cost);
    expect(terms).toHaveLength(2);
    expect(growthProjection(0, 0, cost.upfront, terms)[2].cumulative).toBeCloseTo((2221 * 2 + 1157 * 5) * 0.9);
    expect(forecast(doc).total).toBeCloseTo(cost.tco3y);
  });
});
