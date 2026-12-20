import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { costModels } from "@/lib/cost-models/catalog";
import { LandingCostModels } from "./landing-cost-models";

describe("public Azure cost models", () => {
  const html = renderToStaticMarkup(createElement(LandingCostModels));
  it("publishes one clickable, machine-readable deep link per scenario without JavaScript", () => {
    expect(new Set(costModels.map((item) => item.id)).size).toBe(40);
    for (const { id } of costModels) {
      const path = "/?model=" + id + "#cost-models";
      expect(html).toContain('href="' + path + '"');
      expect(html).toContain('"url":"https://pricing.azuretools.wiki' + path + '"');
    }
    expect(html).toContain('"numberOfItems":40');
    expect(html).not.toContain("Illustrative budget");
  });
  it("states the outcome and usage rules and identifies the illustrative example", () => {
    expect(html).toContain('id="pricing-mandate"');
    expect(html).toContain("controls every material step");
    expect(html).toContain("Illustrative USD rates per million tokens");
    expect(html).toContain("$3.75");
    expect(html).toContain("$0.05 per reply");
  });
});
