import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { REGIONS, regionZones } from "@/lib/azure/regions";
import { avdCsv, defaults, GUIDE, priceAvd } from "@/lib/avd/model";
import { AvdArchitecture } from "./avd-architecture";
import { AvdCosting } from "./avd-costing";

function render(initialRegion: string) {
  return renderToStaticMarkup(createElement(AvdCosting, { initialRegion }, createElement(AvdArchitecture)));
}

describe("AVD regional quotes", () => {
  it("lists every Azure region except Global and keeps the Canadian example off other regions", () => {
    const html = render("eastus");
    for (const { id } of REGIONS.filter(r => r.id !== "global")) expect(html).toContain('value="' + id + '"');
    expect(html).not.toContain('value="global"');
    expect(html).toContain("East US · D8s v5 · CAD");
    expect(html).toContain("East US · Reference design");
    expect(html).toContain("No verified budget");
    expect(html).not.toMatch(/Guide snapshot|9,379\.95|NaN|AVD budget by pool/);
  });

  it("keeps an invalid regional link unpriced until a region is selected", () => {
    const html = render("global");
    expect(html).toContain("Select an Azure region");
    expect(html).not.toMatch(/Guide snapshot|9,379\.95|NaN|AVD budget by pool/);
  });

  it("flags a hypothetical three-zone scenario and suppresses the spare host purchase", () => {
    const region = REGIONS.find(r => r.id !== "global" && regionZones(r.id).zones.length < 3)!;
    const html = render(region.id);
    expect(html).toContain("Hypothetical exercise only");
    expect(html).not.toContain("Set internal spares");
  });

  it("only allows partial retail coverage to price a matching configuration", () => {
    const rates = { ...GUIDE, apps: undefined, desktop: undefined };
    expect(() => priceAvd(defaults, rates)).toThrow(/external/);
    const internal = { ...defaults, external: { ...defaults.external, users: 0 } };
    const csv = avdCsv(internal, rates, "retail", "Malaysia West");
    expect(csv).toContain('"Malaysia West","CAD before tax"');
    expect(csv).toContain('"Desktop per active user","Unavailable"');
    expect(csv).not.toMatch(/undefined|NaN|Canada Central/);
    const v2Only = { ...rates, files: undefined, v2: { storage: .00025, iops: .00006, throughput: .00009 } };
    expect(() => priceAvd(internal, v2Only)).toThrow(/v1/);
    expect(priceAvd({ ...internal, v2: true }, v2Only).sum("budget")).toBeGreaterThan(0);
  });
});
