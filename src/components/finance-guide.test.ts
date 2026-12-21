import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEFAULT_ROI } from "@/lib/finops/plan";
import { GrowthProjection } from "./growth-projection";
import { RoiCalculator } from "./roi-calculator";
import { OutcomeStudio } from "./calculator/outcome-studio";

describe("Cost planning guidance", () => {
  it("keeps automatic hardware and migration estimates distinct from choosing no charge", () => {
    const choices = { ...DEFAULT_ROI, currentMonthly: 10000, refreshYear: 2, benefitPct: 5 };
    const html = renderToStaticMarkup(createElement(RoiCalculator, { choices, currency: "CAD", azureMonthly: 4000 }));
    expect(html.match(/data-cost-help=/g)).toHaveLength(11);
    expect(html).toContain("Use example · CAD 144,000.00");
    expect(html).toContain("Use example · CAD 18,000.00");
    expect(html.match(/No charge/g)).toHaveLength(2);
    expect(html).toContain("Year 2 puts the replacement in month 18");
  });

  it("preserves a saved custom growth rate in read-only mode", () => {
    const html = renderToStaticMarkup(createElement(GrowthProjection, {
      monthly: 5000, currency: "USD", growthPct: -7, readOnly: true,
    }));
    expect(html).toMatch(/<select[^>]+disabled/);
    expect(html).toMatch(/<input[^>]+type="number"[^>]+disabled[^>]+value="-7"/);
    expect(html).toContain("month 13 before fixed costs");
  });

  it("describes every outcome input while keeping the scorecard tied to the existing example", () => {
    const html = renderToStaticMarkup(createElement(OutcomeStudio, { monthly: 1000, currency: "CAD", source: "Test" }));
    expect(html.match(/data-cost-help=/g)).toHaveLength(8);
    expect(html).toContain("Cost per completed order");
    expect(html).toContain("CAD 850.00");
    expect(html).toContain("9,000 successes");
  });
});
