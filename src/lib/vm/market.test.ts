import { describe, expect, it } from "vitest";
import { REGIONS } from "@/lib/azure/regions";
import { vmMarket, vmQuery } from "./market";

describe("VM market selection", () => {
  it("uses Canada Central and USD only as defaults", () => {
    expect(vmMarket()).toEqual({ region: "canadacentral", currency: "USD" });
    expect(vmQuery(vmMarket({ region: "Japan East", currency: "cad" }))).toBe("?region=japaneast&currency=CAD");
  });

  it("keeps every commercial region and currency on round trips", () => {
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
