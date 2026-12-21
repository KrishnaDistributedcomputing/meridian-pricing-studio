import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryPrices, type RetailItem } from "../azure/client";
import ExcelJS from "exceljs";
import { parseUpload, type ParsedLine } from "./parser";
import { matchRetailLines } from "./retail-match";

vi.mock("../azure/client", () => ({
  queryPrices: vi.fn(), retailFailureMessage: () => "Azure pricing is temporarily unavailable.",
}));

function vm(fields: Partial<ParsedLine> = {}): ParsedLine {
  return { lineOrder: 1, service: "Virtual Machines", label: "Linux", region: "Canada Central", sku: "Standard_D2s_v5",
    quantity: "2", usage: "730 hours", licensing: "", term: "Pay as you go", monthlyCost: "12.34", upfrontCost: "0",
    meterIds: [], rates: {}, originalSettings: {}, ...fields };
}

function meter(fields: Partial<RetailItem> = {}): RetailItem {
  return { currencyCode: "USD", type: "Consumption", tierMinimumUnits: 0, unitOfMeasure: "1 Hour",
    retailPrice: 0.1, unitPrice: 0.1, armRegionName: "canadacentral", location: "Canada Central", serviceFamily: "Compute",
    serviceName: "Virtual Machines", productName: "Virtual Machines Dsv5 Series", skuName: "Standard_D2s_v5",
    meterId: "test", meterName: "D2s v5", armSkuName: "Standard_D2s_v5", ...fields };
}

function rates(items: RetailItem[], source: "live" | "stale" | "cache" = "live") {
  vi.mocked(queryPrices).mockResolvedValue({ items, source, fetchedAt: new Date().toISOString() });
}

beforeEach(() => {
  vi.resetAllMocks();
  rates([meter()]);
});

describe("Azure retail matches for existing saved estimates", () => {
  it("prices structured fields and exported Azure descriptions, without putting names in lookups", async () => {
    const row = vm({ sku: "", quantity: null, usage: "", term: "", originalSettings: { "Custom name": "Private reservation" },
      label: "Private reservation — 2 D2s v5 (2 vCPUs, 8 GB RAM) x 730 Hours (Pay as you go), Linux, (Ubuntu Linux), 0 managed disks" });
    const results = await matchRetailLines([row, vm({ term: "" }), vm({ quantity: "4", usage: "120 h" })], "USD", "PAYG");
    expect(results.map((r) => r.monthlyCost)).toEqual(["146.00", "146.00", "48.00"]);
    expect(vi.mocked(queryPrices)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(queryPrices).mock.calls[0][0].filter).toBe("serviceName eq 'Virtual Machines' and armRegionName eq 'canadacentral' and armSkuName eq 'Standard_D2s_v5'");
    expect(row.monthlyCost).toBe("12.34");
  });

  it("uses explicit sizing, operating system and per-month hours embedded in an existing workbook", async () => {
    const book = new ExcelJS.Workbook();
    const tab = book.addWorksheet("Estimate");
    tab.addRow(["Currency", "USD"]);
    tab.addRow(["Service type", "Region", "Custom name", "SKU", "Qty", "OS", "Hours per month", "Term", "Estimated monthly cost"]);
    tab.addRow(["Virtual Machines", "Canada Central", "Windows pilot", "D2s v5", 2, "Linux", 150, "PAYG", 100]);
    const parsed = await parseUpload("export.xlsx", new Uint8Array(await book.xlsx.writeBuffer()));
    if (!parsed.ok || parsed.kind !== "single") throw Error("Expected one estimate.");
    expect(await matchRetailLines(parsed.estimate.lines, parsed.estimate.currency!)).toMatchObject([
      { monthlyCost: "30.00", matched: true },
    ]);
  });

  it("keeps Windows licenses monthly on prepaid reservations and recognizes Hybrid Benefit, Spot and savings plans", async () => {
    rates([meter({ savingsPlan: [{ term: "3 Years", retailPrice: 0.065, unitPrice: 0.065 }] }),
      meter({ type: "Reservation", reservationTerm: "1 Year", retailPrice: 600 }),
      meter({ productName: "Virtual Machines Dsv5 Series Windows", retailPrice: 0.15 }),
      meter({ meterName: "D2s v5 Spot", retailPrice: 0.02 })]);
    const rows = [
      vm({ label: "Windows Server", term: "1 Year Reserved Instance", upfrontCost: "900" }),
      vm({ label: "Windows Server", licensing: "Azure Hybrid Benefit", term: "ri-1" }),
      vm({ term: "3-year savings plan" }), vm({ term: "Spot", upfrontCost: null }),
      vm({ term: "3-year reservation", upfrontCost: "2000" }),
    ];
    expect(await matchRetailLines(rows, "USD")).toMatchObject([
      { monthlyCost: "73.00", upfrontCost: "1200.00", matched: true },
      { monthlyCost: "100.00", upfrontCost: "0", matched: true },
      { monthlyCost: "94.90", matched: true }, { monthlyCost: "29.20", upfrontCost: null, matched: true },
      { monthlyCost: "12.34", upfrontCost: "2000", matched: false },
    ]);
  });

  it("prices standalone disks, App Service and tiered blob capacity in the estimate currency", async () => {
    const blob = { serviceName: "Storage", productName: "General Block Blob v2", meterName: "Hot LRS Data Stored", unitOfMeasure: "1 GB/Month" };
    rates([meter({ serviceName: "Storage", meterName: "P10 ZRS Disk", productName: "Premium SSD Managed Disks", unitOfMeasure: "1/Month", retailPrice: 15 }),
      meter({ serviceName: "Azure App Service", productName: "Azure App Service Premium v3 Plan - Linux", skuName: "P1 v3", meterName: "P1 v3 App", retailPrice: 0.25 }),
      meter(blob), meter({ ...blob, tierMinimumUnits: 100, retailPrice: 0.05 }),
    ].map((r) => ({ ...r, currencyCode: "CAD" })));
    const rows = [
      vm({ service: "Managed Disks", sku: "P10", label: "Premium SSD ZRS", usage: "" }),
      vm({ service: "App Service", sku: "P1v3" }),
      vm({ service: "Azure Blob Storage", sku: "Standard_LRS", label: "Hot", usage: "200 GB" }),
    ];
    expect((await matchRetailLines(rows, "CAD")).map((r) => r.monthlyCost)).toEqual(["30.00", "365.00", "30.00"]);
    expect(vi.mocked(queryPrices).mock.calls.every(([q]) => q.currency === "CAD")).toBe(true);
  });

  it("never guesses missing input, reprices bundled services as compute alone, or drops an upfront charge", async () => {
    const rows = [vm({ label: "" }), vm({ region: "unknown" }), vm({ quantity: null }), vm({ term: "" }), vm({ usage: "" }),
      vm({ label: "Linux, 1 managed disk" }), vm({ label: "Windows + SQL Server" }), vm({ label: "Linux (RHEL)" }),
      vm({ term: "3-year" }), vm({ term: "3-year reservation or PAYG" }), vm({ term: "1-year RI", upfrontCost: null }),
      vm({ sku: "Standard_D2s_v5' or 1 eq 1" }), vm({ label: "Linux D4s v5" }), vm({ label: "Linux 365 hours" }),
      vm({ upfrontCost: "200" }), vm({ service: "Networking", label: "Azure DNS" }), vm({ monthlyCost: "-20" })];
    const matches = await matchRetailLines(rows, "USD");
    matches.forEach((r, i) => expect(r).toMatchObject({ matched: false, monthlyCost: rows[i].monthlyCost, upfrontCost: rows[i].upfrontCost }));
    expect(queryPrices).not.toHaveBeenCalled();
  });

  it("does not truncate a volume, reinterpret daily usage or discard an unexplained recurring fee", async () => {
    rates([meter(), meter({ type: "Reservation", reservationTerm: "1 Year", retailPrice: 600 })]);
    const rows = [
      vm({ service: "Blob Storage", sku: "Standard_LRS", label: "Hot", usage: "1.5 GB" }),
      vm({ label: "Linux, 1.0 managed disk" }),
      vm({ term: "1-year reservation", upfrontCost: "1000" }),
      vm({ usage: "24 hours/day" }), vm({ usage: "1,730 hours" }),
      vm({ label: "Windows Server", licensing: "Azure Hybrid Benefit false" }),
    ];
    const matches = await matchRetailLines(rows, "USD");
    expect(matches.every((r) => !r.matched && r.monthlyCost === "12.34")).toBe(true);
  });

  it("retains paid lines when Azure returns ambiguous, stale, foreign, unavailable or zero rates", async () => {
    for (const items of [[meter(), meter()], [], [meter({ retailPrice: 0 })], [meter({ currencyCode: "CAD" })],
      [meter({ armRegionName: "eastus" })], [meter({ armSkuName: "Standard_D8s_v5" })]]) {
      rates(items);
      expect((await matchRetailLines([vm()], "USD"))[0]).toMatchObject({ matched: false, monthlyCost: "12.34" });
    }
    for (const source of ["stale", "cache"] as const) {
      rates([meter()], source);
      expect((await matchRetailLines([vm()], "USD"))[0]).toMatchObject({ matched: false, monthlyCost: "12.34" });
    }
    vi.mocked(queryPrices).mockRejectedValue(new Error("Offline"));
    expect((await matchRetailLines([vm()], "USD"))[0]).toMatchObject({ matched: false, monthlyCost: "12.34" });
  });

  it("looks up other meters using only the GUID and checks all billing fields locally", async () => {
    const id = "11111111-2222-3333-4444-555555555555";
    const book = new ExcelJS.Workbook();
    const tab = book.addWorksheet("Estimate");
    tab.addRow(["Currency", "USD"]);
    tab.addRow(["Service type", "Region", "SKU", "Product name", "Meter name", "Meter ID", "Unit of measure", "Qty", "Usage", "Term", "Estimated monthly cost"]);
    tab.addRow(["Key Vault", "Canada Central", "Standard", "Key Vault", "Operations", id, "10K", 1, 200, "PAYG", 15]);
    const parsed = await parseUpload("export.xlsx", new Uint8Array(await book.xlsx.writeBuffer()));
    if (!parsed.ok || parsed.kind !== "single") throw Error("Expected one estimate");
    const [row] = parsed.estimate.lines;
    const retail = meter({ serviceName: "Key Vault", productName: "Key Vault", skuName: "Standard", armSkuName: "", meterId: id,
      meterName: "Operations", unitOfMeasure: "10K", retailPrice: 0.03 });
    rates([retail]);
    const change = (changes: Record<string, string>) => ({ ...row, originalSettings: { ...row.originalSettings, ...changes } });
    const rows = [row, { ...change({ "Usage per resource": "200" }), quantity: "2" }, { ...row, quantity: "2" },
      change({ "Meter name": "Other" }), change({ "Product name": "Other" }), change({ "Unit of measure": "1" }),
      { ...row, service: "Other" }, { ...row, sku: "Premium" }, { ...row, region: "East US" }, { ...row, term: "ri-1" },
      change({ "Meter ID": id + "' or 1 eq 1" }), { ...row, meterIds: ["11111111-2222-3333-4444-666666666666"] }];
    const matches = await matchRetailLines(rows, "USD");
    expect(matches.slice(0, 2)).toMatchObject([{ matched: true, monthlyCost: "6.00" }, { matched: true, monthlyCost: "12.00" }]);
    expect(matches.slice(2).every((result) => !result.matched)).toBe(true);
    expect(vi.mocked(queryPrices).mock.calls.map(([q]) => q.filter)).toEqual(["meterId eq '" + id + "'"]);
    rates([{ ...retail, meterId: "11111111-2222-3333-4444-777777777777" }]);
    expect((await matchRetailLines([row], "USD"))[0].matched).toBe(false);
  });

  it.each(["Log Analytics", "Bandwidth"])("shares one %s tier across exact-meter rows and review batches", async service => {
    const id = "11111111-2222-3333-4444-555555555555";
    const row = vm({
      service, sku: "Standard", label: "Metered volume", quantity: "1", usage: "4",
      originalSettings: { "Product name": service, "Meter name": "Volume", "Billing unit": "1 GB", "Meter ID": id },
    });
    const retail = meter({
      serviceName: service, productName: service, meterName: "Volume", meterId: id,
      skuName: "Standard", armSkuName: "", retailPrice: 0, unitOfMeasure: "1 GB",
    });
    rates([retail, { ...retail, tierMinimumUnits: 5, retailPrice: 2 }]);
    // The first 5 GB are free once. Share the USD 10 total in proportion to 4 GB and 6 GB.
    const lines = [row, ...Array.from({ length: 9 }, () => vm()), { ...row, usage: "6" }];
    const matches = await matchRetailLines(lines, "USD");
    expect(matches[0]).toMatchObject({ matched: true, monthlyCost: "4.00" });
    expect(matches[10]).toMatchObject({ matched: true, monthlyCost: "6.00" });
    expect(matches[1]).toMatchObject({ matched: false, monthlyCost: "12.34" });
  });

  it("bounds distinct Azure lookups and keeps over-limit items in the result", async () => {
    const lines = Array.from({ length: 61 }, (_, index) => vm({
      service: "Key Vault", sku: "Standard", usage: "100", quantity: "1",
      originalSettings: { "Product name": "Key Vault", "Meter name": "Operations", "Billing unit": "10K",
        "Meter ID": "11111111-2222-3333-4444-" + String(index).padStart(12, "0") },
    }));
    const results = await matchRetailLines(lines, "USD");
    expect(queryPrices).toHaveBeenCalledTimes(60);
    expect(results.at(-1)).toMatchObject({ matched: false, monthlyCost: "12.34", reason: expect.stringMatching(/60 unique/) });
  });

  it("avoids false differences from rounding more precise exports and retains small charges", async () => {
    rates([meter({ retailPrice: 0.0025 })]);
    const rows = [vm({ monthlyCost: "0.0175", quantity: "1", usage: "7 h" }), vm({ quantity: "1", usage: "1 h" })];
    expect((await matchRetailLines(rows, "USD")).map((r) => Number(r.monthlyCost))).toEqual([0.0175, 0.0025]);
  });

  it("preserves the order of mixed estimates across batches", async () => {
    const lines = Array.from({ length: 27 }, (_, i) => vm({ quantity: String(i + 1), label: i % 6 ? "Linux" : "" }));
    expect((await matchRetailLines(lines, "USD")).map((r) => r.monthlyCost))
      .toEqual(lines.map((_, i) => i % 6 ? ((i + 1) * 73).toFixed(2) : "12.34"));
  });
});
