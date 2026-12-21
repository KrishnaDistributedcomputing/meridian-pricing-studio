import { describe, expect, it } from "vitest";
import { CURRENCIES } from "@/lib/pricing/types";
import { catalogRatesPath, catalogVmPath } from "@/lib/catalog-region";
import { REGIONS } from "@/lib/azure/regions";
import { vmMarket, vmQuery, vmRouteMarket } from "./market";

describe("VM market selection", () => {
  it("uses Canada Central and USD only as defaults", () => {
    expect(vmMarket()).toEqual({ region: "canadacentral", currency: "USD" });
    expect(vmQuery(vmMarket({ region: "Japan East", currency: "cad" }))).toBe("?region=japaneast&currency=CAD");
  });

  it("allows account currency on region-only links and keeps explicit USD across redirects", () => {
    expect(vmQuery(vmRouteMarket({ region: "Japan East" }))).toBe("?region=japaneast");
    expect(vmQuery(vmRouteMarket({ region: "Japan East", currency: "usd" }))).toBe("?region=japaneast&currency=USD");
  });

  it.each(CURRENCIES)("keeps %s from catalog lookup through to VM prices", currency => {
    const path = catalogRatesPath("Virtual Machines", "japaneast", currency);
    expect(path).toContain("currency=" + currency);
    const link = new URL(catalogVmPath("Standard_D4s_v5", "japaneast", currency), "https://example.com");
    const market = vmRouteMarket(Object.fromEntries(link.searchParams));
    expect(market).toEqual({ region: "japaneast", currency });
    expect(vmQuery(market)).toBe(link.search);
  });

  it("keeps every commercial region on round trips", () => {
    for (const { id, name } of REGIONS.filter(region => region.id !== "global")) {
      const market = vmMarket({ region: name, currency: "JPY" });
      expect(market.region).toBe(id);
      const query = Object.fromEntries(new URLSearchParams(vmQuery(market)));
      expect(vmMarket(query)).toEqual({ region: id, currency: "JPY" });
    }
  });

  it("requires a choice for explicit unknown, duplicate and nonregional links", () => {
    for (const region of ["", "global", "unknown", ["eastus", "westus"]]) {
      const market = vmMarket({ region, currency: "EUR" });
      expect(market.region).toBe("");
      expect(vmQuery(market)).toBe("?region=&currency=EUR");
    }
  });
});
