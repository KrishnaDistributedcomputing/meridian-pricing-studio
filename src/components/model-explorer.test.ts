import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { designBudget } from "@/lib/architecture/catalog";
import { costModels, LandingCostModels } from "./landing-cost-models";
import { modelCosts } from "./model-explorer";

describe("public Azure cost models", () => {
  it("makes all twenty examples and reference pages discoverable without JavaScript", () => {
    const html = renderToStaticMarkup(createElement(LandingCostModels));
    expect(new Set(costModels.map((item) => item.id)).size).toBe(20);
    for (const { id } of costModels) expect(html).toContain('href="/architectures/' + id + '"');
    expect(html).toContain('"numberOfItems":20');
  });
  it("reconciles each monthly budget in cents and adjusts just the targeted component", () => {
    for (const model of costModels) {
      const budget = designBudget(model.id);
      const cost = modelCosts(model, model.initial);
      expect(cost.monthly).toEqual(budget.lines.reduce((sum, line) => sum + Math.round(line.monthly * 100), 0));
      const doubled = modelCosts(model, model.initial * 2);
      expect(doubled.monthly - cost.monthly).toBe(cost.components[model.driver].cents);
      expect(doubled.annual).toBe(doubled.monthly * 12);
    }
  });
});
