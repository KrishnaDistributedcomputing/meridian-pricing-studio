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

describe("guided carrier fees", () => {
  it("counts each per-link charge twice and each circuit-wide charge once", () => {
    const result = providerBudget(1036.16, [
      { recurring:"120.25", install:"300", basis:{recurring:"link", install:"circuit"} },
      { recurring:"89.99", install:"50.25", basis:{recurring:"circuit", install:"link"} },
    ])!;
    expect(result.recurring).toBe(330.49);
    expect(result.setup).toBe(400.5);
    expect(result.combined).toBeCloseTo(1366.65);
    expect(result.firstYear).toBeCloseTo(16800.30);
  });

  it("never substitutes an included rate for an unknown amount", () => {
    const row = { recurring:"100", install:"" };
    expect(providerBudget(100, [row])).toBeUndefined();
    expect(providerBudget(100, [{ ...row, install:"5", basis:{install:"pending"} }])).toBeUndefined();
    expect(providerBudget(100, [{ ...row, basis:{install:"included"} }])?.firstYear).toBe(2400);
    expect(providerBudget(100, [{ ...row, basis:{install:"link"} }])).toBeUndefined();
  });
});
