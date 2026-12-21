import { describe, expect, it } from "vitest";
import type { RetailItem } from "../azure/client";
import { newDraft, SERVICES } from "../calculator-builder";
import { computeRates } from "./compute";
import { RateError, type Lookup } from "./types";

function draft(id: string, values: Record<string, string> = {}, quantity = 2) {
  const line = newDraft(SERVICES.find((s) => s.id === id)!, "canadacentral");
  Object.assign(line.values, values);
  return { ...line, quantity: String(quantity) };
}

function row(overrides: Partial<RetailItem> = {}): RetailItem {
  return {
    serviceName: "Virtual Machines", productName: "Virtual Machines Dsv5 Series", skuName: "D4s v5",
    meterName: "D4s v5", armSkuName: "Standard_D4s_v5", unitOfMeasure: "1 Hour",
    retailPrice: 2, unitPrice: 2, currencyCode: "USD", type: "Consumption", tierMinimumUnits: 0,
    meterId: "example", armRegionName: "canadacentral", location: "Canada Central", serviceFamily: "Compute",
    ...overrides,
  };
}

function lookup(...items: RetailItem[]): Lookup {
  return async (serviceName, filters, scope) => items.filter((item) =>
    item.serviceName === serviceName && item.armRegionName === (scope === "global" ? "Global" : "canadacentral") &&
    Object.entries(filters ?? {}).every(([key, value]) => item[key as keyof RetailItem] === value));
}

const ri1 = { type: "Reservation", reservationTerm: "1 Year", retailPrice: 1200 };
const ri3 = { type: "Reservation", reservationTerm: "3 Years", retailPrice: 1800 };
const savingsPlan = [{ term: "1 Year", retailPrice: 1, unitPrice: 1 }, { term: "3 Years", retailPrice: 0.5, unitPrice: 0.5 }];
const win = { productName: "Virtual Machines Dsv5 Series Windows", retailPrice: 3 };
const spot = { skuName: "D4s v5 Spot", meterName: "D4s v5 Spot" };
const disk = row({
  serviceName: "Storage", productName: "Premium SSD Managed Disks", skuName: "P10 LRS",
  meterName: "P10 LRS Disk", unitOfMeasure: "1/Month", retailPrice: 10,
});

describe("compute meter matching", () => {
  it("recognizes a bare Basic Linux App Service meter", async () => {
    const app = draft("app", { sku: "B1", os: "Linux", hours: "100" });
    const rates = await computeRates(app, lookup(row({
      serviceName: "Azure App Service", productName: "Azure App Service Basic Plan - Linux",
      skuName: "B1", meterName: "B1", retailPrice: 0.25,
    })));
    expect(rates[0]).toMatchObject({ payg: 50, flexible: false });
  });

  it("amortizes published commitments at full utilization and keeps Windows software at requested runtime", async () => {
    const vm = draft("vm", { os: "Windows Server", hours: "100", osDisk: "P10 · Premium SSD · 128 GiB" });
    const find = lookup(row({ savingsPlan }), row(ri1), row(ri3), row(win), row({ ...win, ...ri1 }),
      row({ type: "DevTestConsumption" }), row({ skuName: "D4s v5 Low Priority" }),
      row({ ...spot, retailPrice: 0.25 }), row({ ...win, ...spot, retailPrice: 0.5 }), disk);
    const parts = await computeRates(vm, find);
    expect(parts).toHaveLength(3);
    expect(parts[0]).toMatchObject({ flexible: true, payg: 400, ri1: 200, ri3: 100, sp1: 1460, sp3: 730, spot: 50 });
    expect(parts[1]).toEqual({ label: "Windows Server license", payg: 200, spot: 50 });
    expect(parts[2]).toEqual({ label: "P10 LRS OS disk", payg: 20 });
    vm.values.license = "Azure Hybrid Benefit";
    expect(await computeRates(vm, find)).toEqual([parts[0], parts[2]]);
  });

  it("rejects a missing license or OS disk, an ambiguous PAYG price or a different SKU", async () => {
    const vm = draft("vm", { os: "Windows Server" });
    await expect(computeRates(vm, lookup(row()))).rejects.toThrow(/Windows Server/);
    await expect(computeRates(draft("vm", { osDisk: "P10 · Premium SSD · 128 GiB" }), lookup(row()))).rejects.toThrow(/P10/);
    await expect(computeRates(draft("vm"), lookup(row(), row({ retailPrice: 3 })))).rejects.toThrow(/Several/);
    await expect(computeRates(draft("vm"), lookup(row({ armSkuName: "Standard_D8s_v5" })))).rejects.toThrow(RateError);
  });

  it("omits duplicate terms, low priority and unmatched Windows spot rates", async () => {
    const [compute] = await computeRates(draft("vm", { os: "Windows Server" }),
      lookup(row(), row({ ...spot }), row(win), row(ri1), row({ ...ri1, retailPrice: 1300 }), row({ skuName: "D4s v5 Low Priority" })));
    expect(compute).toEqual({ label: "Standard_D4s_v5 compute", flexible: true, payg: 2920 });
  });

  it.each([["Free", 0], ["Standard", 20], ["Premium", 120]] as const)("counts AKS nodes and %s control planes separately", async (tier, price) => {
    const aks = draft("aks", { tier, nodes: "3", hours: "100", osDisk: "P10 · Premium SSD · 128 GiB" });
    const parts = await computeRates(aks, lookup(row(), row(ri1), disk,
      row({ serviceName: "Azure Kubernetes Service", productName: "Azure Kubernetes Service", meterName: "Standard Uptime SLA", retailPrice: 0.1 }),
      row({ serviceName: "Azure Kubernetes Service", productName: "Azure Kubernetes Service", meterName: "Standard Long Term Support", retailPrice: 0.6 })));
    expect(parts.map((p) => p.payg)).toEqual([1200, price, 60]);
    expect(parts[0].ri1).toBe(600);
  });

  it("counts per-disk operations in 10K units and does not mix LRS with ZRS", async () => {
    const line = draft("disk", { sku: "E10 · Standard SSD · 128 GiB", replicas: "ZRS", operations: "25000" });
    const zrs = row({ ...disk, productName: "Standard SSD Managed Disks", skuName: "E10 ZRS", meterName: "E10 ZRS Disk" });
    const ops = row({ ...zrs, meterName: "E10 ZRS Disk Operations", unitOfMeasure: "10K", retailPrice: 0.5 });
    const parts = await computeRates(line, lookup(zrs, ops, row({ ...zrs, skuName: "E10 LRS", meterName: "E10 LRS Disk" })));
    expect(parts.map((p) => p.payg)).toEqual([20, 2.5]);
    await expect(computeRates(line, lookup(zrs))).rejects.toThrow(/operations/);
  });

  it("attaches a managed disk reservation only to its independently selected disk", async () => {
    const find = lookup(disk, row({ ...disk, ...ri1 }), row());
    const [part] = await computeRates(draft("disk"), find);
    expect(part).toMatchObject({ flexible: true, payg: 20, ri1: 200 });
    const [, attached] = await computeRates(draft("vm", { osDisk: "P10 · Premium SSD · 128 GiB" }), find);
    expect(attached.ri1).toBeUndefined();
  });

  it("uses the current regional disk transaction meter and applies the hourly SSD cap per disk", async () => {
    const line = draft("disk", { sku: "E10 · Standard SSD · 128 GiB", replicas: "ZRS", operations: "1000000000" });
    const zrs = row({ ...disk, productName: "Standard SSD Managed Disks", skuName: "E10 ZRS", meterName: "E10 ZRS Disk" });
    const recent = row({ ...zrs, skuName: "Disk Transactions ZRS", meterName: "Disk Transactions ZRS Disk Operations",
      unitOfMeasure: "10K", retailPrice: 0.0036 });
    const legacy = row({ ...zrs, meterName: "E10 ZRS Disk Operations", unitOfMeasure: "10K", retailPrice: 0.002 });
    const parts = await computeRates(line, lookup(zrs, legacy, recent));
    expect(parts[1].payg).toBeCloseTo(428000 * 730 * 2 / 10000 * 0.0036);
    expect(parts[1].label).toContain("cap");
    await expect(computeRates(line, lookup(zrs, row({ ...recent, unitOfMeasure: "1 Hour" })))).rejects.toThrow(/operations/);
  });

  it("ignores reservation totals in an unrelated unit", async () => {
    const [base] = await computeRates(draft("vm"), lookup(row(), row({ ...ri1, unitOfMeasure: "10K" })));
    expect(base.ri1).toBeUndefined();
  });

  it("matches the App Service OS, size and tier before evaluating commitments", async () => {
    const linux = row({ serviceName: "Azure App Service", productName: "Azure App Service Premium v3 Plan - Linux",
      skuName: "P1 v3", meterName: "P1 v3 App", savingsPlan });
    const windows = row({ ...linux, productName: "Azure App Service Premium v3 Plan", retailPrice: 4, savingsPlan: undefined });
    const find = lookup(linux, windows, row({ ...linux, ...ri1 }), row({ ...linux, skuName: "P2 v3", meterName: "P2 v3 App" }));
    expect((await computeRates(draft("app"), find))[0]).toMatchObject({ payg: 2920, sp1: 1460, ri1: 200 });
    expect((await computeRates(draft("app", { os: "Windows" }), find))[0]).toEqual({ label: "P1v3 · Windows App Service", flexible: true, payg: 5840 });
    await expect(computeRates(draft("app", { sku: "B1" }), find)).rejects.toThrow(RateError);
  });
});

describe("SQL Database General Purpose Gen5", () => {
  const prefix = "SQL Database Single/Elastic Pool General Purpose - ";
  const sql = row({ serviceName: "SQL Database", productName: prefix + "Compute Gen5", skuName: "4 vCore", meterName: "vCore" });
  const license = row({ ...sql, productName: prefix + "SQL License", armRegionName: "Global", skuName: "vCore", retailPrice: 0.5 });
  const space = row({ ...sql, productName: prefix + "Storage", meterName: "General Purpose Data Stored", unitOfMeasure: "1 GB/Month", retailPrice: 0.25 });
  const reserved = row({ ...sql, ...ri1, skuName: "vCore" });
  const line = draft("sql", { sku: "GP_Gen5_4", storage: "256", hours: "100" });

  it("uses single-core compute and scales savings-plan charges for every core and license", async () => {
    const perCore = row({ ...sql, skuName: "1 vCore", retailPrice: 0.18266,
      savingsPlan: [{ term: "1 Year", retailPrice: 0.146128, unitPrice: 0.146128 }] });
    const software = row({ ...license, retailPrice: 0.099966,
      savingsPlan: [{ term: "1 Year", retailPrice: 0.0799728, unitPrice: 0.0799728 }] });
    const parts = await computeRates(line, lookup(perCore, sql, sql, software, space, reserved));
    expect(parts[0].payg).toBeCloseTo(0.18266 * 4 * 100 * 2);
    expect(parts[0].sp1).toBeCloseTo(0.146128 * 4 * 730 * 2);
    expect(parts[0].ri1).toBe(800);
    expect(parts[2].sp1).toBeCloseTo(0.0799728 * 4 * 730 * 2);
    expect(parts[2].ri1).toBeUndefined();
    const [sized] = await computeRates(line, lookup(row({ ...sql, savingsPlan }), software, space));
    expect(sized).toMatchObject({ payg: 400, sp1: 730 * 4 * 2, sp3: 730 * 4 });
  });

  it("sizes consumption once, reservations and global licensing per vCore, and storage per GB", async () => {
    const parts = await computeRates(line, lookup(sql, license, space, reserved));
    expect(parts.map((p) => p.payg)).toEqual([400, 128, 400]);
    expect(parts[0].ri1).toBe(800);
    await expect(computeRates(line, lookup(sql, space))).rejects.toThrow(/SQL license/);
  });

  it("requires both base and zonal rates, replaces storage, and omits SQL licensing under AHB", async () => {
    const zonal = row({ ...sql, skuName: "4 vCore Zone Redundancy", meterName: "Zone Redundancy vCore", retailPrice: 1 });
    const zrSpace = row({ ...space, meterName: "General Purpose Zone Redundancy Data Stored", retailPrice: 0.5 });
    const zr = draft("sql", { ...line.values, zone: "Yes", license: "Azure Hybrid Benefit" });
    await expect(computeRates(zr, lookup(sql, zonal, space))).rejects.toThrow(/Zone Redundancy Data Stored/);
    const parts = await computeRates(zr, lookup(sql, zonal, space, zrSpace, reserved));
    expect(parts.map((p) => p.payg)).toEqual([400, 200, 256]);
    expect(parts.every((p) => p.ri1 === undefined)).toBe(true);
    const zrRI = row({ ...zonal, ...ri1, skuName: "vCore ZR Zone Redundancy", retailPrice: 600 });
    const priced = await computeRates(zr, lookup(sql, zonal, space, zrSpace, reserved, zrRI));
    expect(priced.map((p) => p.ri1)).toEqual([800, 400, undefined]);
  });
});
