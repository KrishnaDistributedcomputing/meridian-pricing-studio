import { describe, expect, it } from "vitest";
import { calculatorPath, isCalculator, oldCalculatorLogin } from "./calculator-links";
import { catalog } from "./architecture/catalog";
import { gate } from "./agent/negotiate";

describe("shareable calculator routes", () => {
  it("uses an exact match for the original calculator login", () => {
    const params = new URLSearchParams("next=%2Fstudio%2Fcalculator");
    expect(oldCalculatorLogin("/login", params)).toBe(true);
    expect(oldCalculatorLogin("/about", params)).toBe(false);
    expect(oldCalculatorLogin("/login", new URLSearchParams("next=/studio/calculator&mode=create"))).toBe(false);
    expect(oldCalculatorLogin("/login", new URLSearchParams("next=/studio/calculator&sso=error"))).toBe(false);
    expect(oldCalculatorLogin("/login", new URLSearchParams("next=/studio/calculator%3Fcustomer=private"))).toBe(false);
  });
  it("links every reference design and keeps the demo and calculator separate", () => {
    for (const id of [...catalog.map(x => x.id), "demo"]) {
      const path = calculatorPath(id);
      expect(path).toBe("/calculator/" + id);
      expect(isCalculator(path)).toBe(true);
      expect(gate(path, "text/markdown", false).action).toBe("next");
    }
    expect(isCalculator("/calculator-changes")).toBe(false);
    expect(calculatorPath()).toBe("/calculator");
    for (const path of ["?customer=private", "abc#details", "avd?a=1", "https://external.example"]) {
      expect(calculatorPath(path)).toBe("/calculator");
    }
  });
});
