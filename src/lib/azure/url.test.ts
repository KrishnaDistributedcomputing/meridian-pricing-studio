import { describe, expect, it } from "vitest";
import { assertRetailUrl, buildRetailUrl, escapeOData } from "./url";

describe("retail price URLs", () => {
  it("pins the preview API version, currency, and primary meters", () => {
    const url = new URL(buildRetailUrl("serviceName eq 'Virtual Machines' and armRegionName eq 'canadacentral'", "CAD"));
    expect(url.hostname).toBe("prices.azure.com");
    expect(url.searchParams.get("api-version")).toBe("2023-01-01-preview");
    expect(url.searchParams.get("currencyCode")).toBe("CAD");
    expect(url.searchParams.get("meterRegion")).toBe("'primary'");
    expect(url.searchParams.get("$filter")).toContain("canadacentral");
  });

  it("rejects links that leave Microsoft's price host", () => {
    expect(() => assertRetailUrl("https://example.com/api/retail/prices")).toThrow();
    expect(assertRetailUrl("https://prices.azure.com:443/api/retail/prices?$skip=1000").hostname).toBe("prices.azure.com");
  });

  it("escapes quotes in filter values", () => {
    expect(escapeOData("Bob's VM")).toBe("Bob''s VM");
  });
});
