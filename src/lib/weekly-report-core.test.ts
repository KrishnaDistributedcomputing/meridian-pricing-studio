import { describe, expect, it } from "vitest";
import { weeklyReportText } from "./weekly-report-core";

describe("weekly report", () => {
  it("lists totals, changes and capacity, and says None for empty sections", () => {
    const { subject, text } = weeklyReportText({
      orgName: "Contoso",
      estimates: { count: 3, monthly: 12000, currency: "USD" },
      changedEstimates: [{ name: "ERP landing zone", monthly: 5000, currency: "USD" }],
      changedSheets: [],
      awaiting: [{ title: "GPU cluster", monthly: null }],
      approved: [],
    }, "https://example.test");
    expect(subject).toBe("Meridian weekly summary: Contoso");
    expect(text).toContain("Calculator estimates: 3, $12,000.00 a month in total.");
    expect(text).toContain("• ERP landing zone: $5,000.00 a month");
    expect(text).toContain("• GPU cluster: price not set");
    expect(text).toContain("What-if sheets changed this week:\nNone.");
    expect(text).toContain("https://example.test/overview");
  });
});
