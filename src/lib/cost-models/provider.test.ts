import { describe, expect, it } from "vitest";
import { providerBudget } from "./provider";

describe("ExpressRoute provider quote", () => {
  it("separates installation from recurring fees for independent provider quotes", () => {
    const first = { recurring: "129.11", install: "490" };
    const second = { recurring: "250.50", install: "450" };
    const budget = providerBudget(1472.16, [first, second])!;
    expect(budget.recurring).toBe(379.61);
    expect(budget.combined).toBeCloseTo(1851.77);
    expect(budget.firstYear).toBeCloseTo(1851.77 * 12 + 940);
    expect(providerBudget(1036.16, [first])?.firstYear).toBeCloseTo((1036.16 + 129.11) * 12 + 490);
  });
  it("requires explicit charges and a priced Azure estimate", () => {
    for (const fee of [""," ","-10","Infinity","1e3","0.009"]) {
      expect(providerBudget(420, [{recurring:fee,install:"20"}])).toBeUndefined();
    }
    const included = [{recurring:"0",install:"0"}];
    expect(providerBudget(420, included)?.combined).toBe(420);
    expect(providerBudget(0, included)).toBeUndefined();
  });
});
