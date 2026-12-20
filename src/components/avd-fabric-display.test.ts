import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DisplayContext } from "@/lib/display-client";
import { createDisplayFormat, defaultDisplay } from "@/lib/display-format";
import { AvdCosting } from "./avd-costing";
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
});
