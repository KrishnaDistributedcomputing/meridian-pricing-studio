import { describe, expect, it } from "vitest";
import { CURRENCIES } from "../pricing/types";
import { currencyForRegion } from "./region-currency";
import { REGIONS } from "./regions";

describe("regional pricing defaults", () => {
  it("chooses a supported currency or defaults to USD", () => {
    for (const region of REGIONS.filter(r => r.id.startsWith("australia"))) {
      expect(currencyForRegion(region.id), region.name).toBe("AUD");
    }
    for (const region of REGIONS) expect(CURRENCIES).toContain(currencyForRegion(region.id));
    for (const [region, currency] of Object.entries({
      canadacentral: "CAD", canadaeast: "CAD", eastus: "USD", uksouth: "GBP", westeurope: "EUR",
      northeurope: "EUR", germanywestcentral: "EUR", centralindia: "INR", australiacentral: "AUD",
      japanwest: "JPY", southeastasia: "USD", switzerlandnorth: "USD", unknown: "USD",
    })) expect(currencyForRegion(region)).toBe(currency);
  });
});
