import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DisplayContext } from "@/lib/display-client";
import { createDisplayFormat, defaultDisplay } from "@/lib/display-format";
import { pilot, type FabricRates } from "@/lib/fabric/engine";
import { AvdCosting } from "./avd-costing";
import { FabricRecovery } from "./fabric-controls";
import { FabricDiagram } from "./fabric-diagram";

const profile = createDisplayFormat({
  ...defaultDisplay, locale: "de-DE", precision: "4", dateFormat: "iso", timeZone: "America/Toronto",
});

describe("workload profile formats", () => {
  it("formats AVD prices and guide date without losing fractional unit rates", () => {
    const html = renderToStaticMarkup(createElement(DisplayContext.Provider, { value: profile }, createElement(AvdCosting)));
    expect(html).toContain("Guide snapshot · 2026-11-04");
    expect(html).toContain("CAD 9.379,9525");
    expect(html).toContain("5.420 VM-hours");
    expect(html).toContain("CAD 0,3706476826");
  });

  it("keeps missing autoscale charges distinct from a verified shared-pool calculation", () => {
    const html = renderToStaticMarkup(createElement(FabricDiagram, {
      sku: "F16", region: "UK South", monthly: null, capacity: null, spark: null, storage: null,
      licenses: null, dr: null, extra: null,
    }));
    expect(html).toContain('aria-label="Spark, cost unavailable"');
  });

  it("applies profile preferences to the Fabric diagram and its individual USD charges", () => {
    const html = renderToStaticMarkup(createElement(DisplayContext.Provider, { value: profile },
      createElement(FabricDiagram, {
        sku: "F16", region: "Canada Central", monthly: 1356.78, capacity: 1234.56,
        storage: 100.22, licenses: 22, dr: 0, extra: 0,
      })));
    expect(html).toContain("USD 1.356,7800 per month");
    expect(html).toContain("USD 1.234,5600");
    expect(html).toContain("USD 100,2200");
  });

  it("keeps every digit of the regional OneLake recovery rates when comparing protection", () => {
    const rates: FabricRates = {
      region: "uksouth", payg: .21, ri1: 1094, ri3: 3282, spark: .21, cache: .25, hot: .024,
      cool: .0131, cold: .005, hotDr: .0624, coolDr: .0428, coldDr: .00972,
      source: "live", pricedAt: "2026-12-20T00:00:00Z",
    };
    const html = renderToStaticMarkup(createElement(DisplayContext.Provider, { value: profile },
      createElement(FabricRecovery, {
        input: { ...pilot, region: rates.region, hot: 0, cold: 1000 }, rates, busy: false, apply: () => {},
      })));
    expect(html).toContain("USD 0,0050 → USD 0,00972");
    expect(html).toContain("Change USD 4,7200");
  });
});
