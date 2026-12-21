import { describe, expect, it } from "vitest";
import { calculatorPath, calculatorSection, calculatorViewPath, isCalculator, oldCalculatorLogin } from "./calculator-links";
import { catalog } from "./architecture/catalog";
import { gate } from "./agent/negotiate";

describe("shareable calculator routes", () => {
  it("mirrors the displayed reference in the address bar only on vanity pages", () => {
    for (const { id } of catalog) {
      const path = "/calculator/" + id;
      expect(calculatorSection(path)).toBe(id);
      expect(calculatorViewPath("/calculator/demo", "Architectures", id)).toBe(path);
      expect(calculatorViewPath(path, "Guided demo", id)).toBe("/calculator/demo");
      expect(calculatorViewPath(path, "Model", id)).toBe("/calculator");
    }
    expect(calculatorSection("/calculator")).toBe("");
    expect(calculatorSection("/calculator/demo")).toBe("demo");
    expect(calculatorViewPath("/calculator/avd", "Architectures", "")).toBe("/calculator");
    expect(calculatorViewPath("/calculator", "Architectures", "avd?customer=private")).toBe("/calculator");
    for (const path of ["/studio/calculator", "/calculator-changes", "/s/estimate"]) {
      expect(calculatorSection(path)).toBeNull();
      expect(calculatorViewPath(path, "Architectures", "avd")).toBeNull();
    }
  });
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
