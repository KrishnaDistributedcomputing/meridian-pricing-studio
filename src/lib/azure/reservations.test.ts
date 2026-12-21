import { describe, expect, it } from "vitest";
import type { RetailItem } from "./client";
import { matchReservation, reservationTerms } from "./reservations";
import { costLine } from "../pricing/engine";
import type { BomLine } from "../pricing/types";

function row(input: Partial<RetailItem>): RetailItem {
  return {
    currencyCode: "USD",
    tierMinimumUnits: 0,
    retailPrice: 0,
    unitPrice: 0,
    armRegionName: "eastus",
    location: "US East",
    meterId: "m",
    meterName: "vCore",
    productName: "SQL Database Single/Elastic Pool General Purpose - Compute Gen5",
    skuName: "vCore",
    serviceName: "SQL Database",
    serviceFamily: "Databases",
    unitOfMeasure: "1 Hour",
    type: "Consumption",
    ...input,
  };
}

describe("reservations for priced meters", () => {
  it("reserves a sized SQL SKU per vCore", () => {
    const sample = row({ skuName: "4 vCore", retailPrice: 0.73 });
    const rows = [
      row({ type: "Reservation", reservationTerm: "1 Year", retailPrice: 867 }),
      row({ type: "Reservation", reservationTerm: "3 Years", retailPrice: 1800 }),
      row({ type: "Reservation", reservationTerm: "1 Year", skuName: "vCore ZR Zone Redundancy", meterName: "Zone Redundancy vCore", retailPrice: 520 }),
    ];
    expect(reservationTerms(matchReservation(sample, rows))).toEqual({ ri1: 3468, ri3: 7200 });
  });

  it("adds the zone-redundancy reservation, and only offers terms that cover both parts", () => {
    const sample = row({ skuName: "4 vCore Zone Redundancy", meterName: "Zone Redundancy vCore" });
    const rows = [
      row({ type: "Reservation", reservationTerm: "1 Year", retailPrice: 867 }),
      row({ type: "Reservation", reservationTerm: "3 Years", retailPrice: 1800 }),
      row({ type: "Reservation", reservationTerm: "1 Year", skuName: "vCore ZR Zone Redundancy", meterName: "Zone Redundancy vCore", retailPrice: 520 }),
    ];
    expect(reservationTerms(matchReservation(sample, rows))).toEqual({ ri1: (867 + 520) * 4 });
  });

  it("finds Foundry PTU reservations by meter, including the one-month term", () => {
    const sample = row({ serviceName: "Foundry Models", productName: "Azure OpenAI", skuName: "Provisioned Managed Global", meterName: "Provisioned Managed Global Unit", unitOfMeasure: "1/Hour", retailPrice: 1 });
    const rows = [
      row({ ...sample, type: "Reservation", productName: "Azure AI Foundry Provisioned Throughput Reservation", reservationTerm: "1 Month", retailPrice: 260 }),
      row({ ...sample, type: "Reservation", productName: "Azure AI Foundry Provisioned Throughput Reservation", reservationTerm: "1 Year", retailPrice: 2652 }),
    ];
    expect(reservationTerms(matchReservation(sample, rows))).toEqual({ rim: 260, ri1: 2652 });
  });

  it("matches the same SKU and meter directly, and ignores unrelated rows", () => {
    const sample = row({ serviceName: "Azure App Service", skuName: "P1 v3", meterName: "P1 v3 App" });
    const rows = [
      row({ ...sample, type: "Reservation", reservationTerm: "1 Year", retailPrice: 885 }),
      row({ ...sample, type: "Reservation", reservationTerm: "1 Year", skuName: "P2 v3", meterName: "P2 v3 App", retailPrice: 1770 }),
    ];
    expect(reservationTerms(matchReservation(sample, rows))).toEqual({ ri1: 885 });
    expect(matchReservation(row({ skuName: "S1", meterName: "S1 Unit" }), rows)).toEqual([]);
  });

  it("excludes incompatible markets and conflicting term commitments", () => {
    const commitment = row({ type: "Reservation", reservationTerm: "1 Year", retailPrice: 950 });
    const invalid = [{ ...commitment, productName: "Other" }, { ...commitment, armRegionName: "eastasia" },
      { ...commitment, skuName: "2 vCore" }, { ...commitment, currencyCode: "EUR" }, { ...commitment, retailPrice: -9 }];
    expect(matchReservation(row({}), invalid)).toEqual([]);
    expect(reservationTerms(matchReservation(row({}), [commitment, { ...commitment, retailPrice: 930 }]))).toEqual({});
  });

  it("prices a one-month reservation as the monthly commitment, whatever the hours", () => {
    const line = {
      id: "ptu", kind: "meter", serviceName: "Foundry Models", serviceFamily: "AI + Machine Learning", role: "PTU", group: "", notes: "",
      region: "eastus", quantity: 50, hoursPerMonth: 730, model: "ri-1m", riBilling: "monthly", hybridBenefit: null, spec: "", sku: null,
      prices: { standard: { unit: "hour", payg: 1, rim: 260, ri1: 2652 } }, components: [], pricedCurrency: "USD", priceSource: "live", pricedAt: null, draft: {},
    } as unknown as BomLine;
    const doc = { eaDiscountPct: 0, devTest: false, hybridBenefit: false };
    expect(costLine(line, doc).monthly).toBe(13000);
    expect(costLine({ ...line, model: "payg" }, doc).monthly).toBe(36500);
    expect(costLine({ ...line, model: "ri-1" }, doc).monthly).toBe(11050);
  });
});

describe("per-VM components", () => {
  it("scales a perUnit component with the line's quantity, and leaves others alone", () => {
    const line = {
      id: "vm", kind: "vm", serviceName: "Virtual Machines", serviceFamily: "Compute", role: "VMs", group: "", notes: "",
      region: "eastus", quantity: 4, hoursPerMonth: 730, model: "payg", riBilling: "monthly", hybridBenefit: null, spec: "", sku: null,
      prices: { standard: { unit: "hour", payg: 0.192 } },
      components: [
        { id: "asr", label: "Site Recovery", serviceName: "Azure Site Recovery", spec: "", prices: { standard: { unit: "month", payg: 25, usage: 1 } }, quantity: 1, hoursPerMonth: 730, model: "payg", riBilling: "monthly", followParent: false, perUnit: true },
        { id: "disk", label: "Disks", serviceName: "Storage", spec: "", prices: { standard: { unit: "month", payg: 100 } }, quantity: 4, hoursPerMonth: 730, model: "payg", riBilling: "monthly", followParent: false },
      ],
      pricedCurrency: "USD", priceSource: "live", pricedAt: null, draft: {},
    } as unknown as BomLine;
    const doc = { eaDiscountPct: 0, devTest: false, hybridBenefit: false };
    const vms = 0.192 * 730;
    expect(costLine(line, doc).monthly).toBeCloseTo(vms * 4 + 25 * 4 + 400, 2);
    expect(costLine({ ...line, quantity: 8 }, doc).monthly).toBeCloseTo(vms * 8 + 25 * 8 + 400, 2);
  });
});
