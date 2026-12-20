import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EstimateLineTable } from "./estimate-lines";

describe("estimate line table", () => {
  it("rounds raw decimal costs only for display, including totals", () => {
    const html = renderToStaticMarkup(createElement(EstimateLineTable, {
      currency: "USD",
      monthlyTotal: null,
      upfrontTotal: "6123.46892",
      lines: [
        { service: "Azure DNS", label: "Public", region: "Global", sku: "", quantity: null, term: "", monthlyCost: "5571.12034", upfrontCost: null },
      ],
    }));
    expect(html.match(/USD 5,571\.12/g)).toHaveLength(2);
    expect(html).toContain("USD 6,123.47");
    expect(html).not.toContain("5571.12034");
  });

  it("links services, hides blank columns, and keeps support out of the table", () => {
    const html = renderToStaticMarkup(createElement(EstimateLineTable, {
      currency: "USD",
      monthlyTotal: "325.87",
      upfrontTotal: "0",
      lines: [
        { service: "Application Gateway", label: "WAF v2", region: "Canada Central", sku: "", quantity: null, term: "", monthlyCost: "325.87", upfrontCost: "0" },
        { service: "Support", label: "0", region: "", sku: "", quantity: null, term: "", monthlyCost: "0", upfrontCost: null },
        { service: "Azure DNS", label: "", region: "Zone 1, DNS, Public; 10 hosted DNS zones, 10 DNS queries", sku: "", quantity: null, term: "", monthlyCost: "1.50", upfrontCost: "0" },
      ],
    }));
    expect(html).toContain('href="/catalog?service=Application+Gateway&amp;region=canadacentral"');
    expect(html).toContain("Application Gateway");
    expect(html).toContain("10 hosted DNS zones");
    expect(html).toContain("Global");
    expect(html).toContain("USD 325.87");
    expect(html).toContain("USD 1.50");
    expect(html).toContain("USD 0.00");
    expect(html).toContain(">Total<");
    expect(html).not.toContain(">SKU<");
    expect(html).not.toContain(">Qty<");
    expect(html).not.toContain(">Term<");
    expect(html).not.toContain(">Support<");
  });
});