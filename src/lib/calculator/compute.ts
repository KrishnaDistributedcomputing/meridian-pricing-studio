import type { RetailItem } from "../azure/client";
import type { Draft } from "../calculator-builder";
import { billableDiskOperations, DISK_PRODUCT, diskOperationsMeter } from "../disks";
import { HOURS_PER_MONTH } from "../pricing/types";
import { RateError, type Lookup, type RatePart } from "./types";

const HOUR = /^1[ /]Hour$/i;
const MONTH = /^1[ /]Month$/i;

// A published zero is valid for a free tier. In a paid compute or disk row a missing
// or zero rate must not create a free resource or a fictitious 100% saving.
function required(rows: RetailItem[], label: string, unit = HOUR) {
  const matches = rows.filter((item) => item.type === "Consumption" && unit.test(item.unitOfMeasure));
  if (matches.length > 1) throw new RateError(`Several retail meters match ${label}. Select the exact meter under Other Azure service.`);
  const item = matches[0];
  if (!item || item.tierMinimumUnits !== 0 || !Number.isFinite(item.retailPrice) || item.retailPrice <= 0) {
    throw new RateError(`No exact retail rate for ${label}. Check the region, SKU and currency.`);
  }
  return item;
}

function optional(rows: { retailPrice: number }[]): number | undefined {
  const value = rows[0]?.retailPrice;
  return rows.length === 1 && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Reservations cover a full term. A savings plan commits to spend in every hour of the term. */
function commitments(item: RetailItem, reservations: RetailItem[], quantity: number, cores = 1): Partial<RatePart> {
  const terms: Partial<RatePart> = {};
  for (const [term, months, ri, sp] of [["1 Year", 12, "ri1", "sp1"], ["3 Years", 36, "ri3", "sp3"]] as const) {
    const total = optional(reservations.filter((r) => r.type === "Reservation" && r.reservationTerm === term &&
      r.tierMinimumUnits === 0 && r.unitOfMeasure === item.unitOfMeasure));
    if (total !== undefined) terms[ri] = total * quantity * cores / months;
    const hourly = optional((item.savingsPlan ?? []).filter((p) => p.term === term));
    if (hourly !== undefined && HOUR.test(item.unitOfMeasure)) terms[sp] = hourly * HOURS_PER_MONTH * quantity * cores;
  }
  return terms;
}

function sameMeter(sample: RetailItem, rows: RetailItem[]) {
  return rows.filter((row) => row.skuName === sample.skuName && row.meterName === sample.meterName && row.productName === sample.productName);
}

async function vmParts({ values, service }: Draft, count: number, lookup: Lookup): Promise<RatePart[]> {
  const { sku, os, license } = values;
  const aks = service.id === "aks";
  const hours = Number(values.hours) * count;
  const rows = (await lookup("Virtual Machines", { armSkuName: sku }))
    .filter((r) => r.armSkuName === sku && !/low priority|promo|spot plus/i.test(`${r.productName} ${r.skuName} ${r.meterName}`));
  const byOS = (windows: boolean, spot = false) => rows.filter((r) =>
    /windows/i.test(r.productName) === windows && /\bspot\b/i.test(`${r.skuName} ${r.meterName}`) === spot);
  const base = required(byOS(false), `${sku} base compute`);
  const compute: RatePart = {
    label: aks ? `AKS compute · ${count} Linux nodes` : `${sku} compute`,
    flexible: true, payg: base.retailPrice * hours,
    ...commitments(base, sameMeter(base, rows), count),
  };
  const parts = [compute];
  const spotPrice = (windows: boolean) => optional(byOS(windows, true).filter((r) =>
    r.type === "Consumption" && r.tierMinimumUnits === 0 && HOUR.test(r.unitOfMeasure)));
  const linuxSpot = spotPrice(false);
  if (linuxSpot !== undefined && !aks) compute.spot = linuxSpot * hours;
  if (!aks && os === "Windows Server" && license !== "Azure Hybrid Benefit") {
    // Reservations cover the host. Keep the Windows license at its hourly software cost.
    const windows = required(byOS(true), `${sku} Windows Server`);
    const delta = windows.retailPrice - base.retailPrice;
    if (delta < 0) throw new RateError("The Windows and base compute rates are inconsistent.");
    const software: RatePart = { label: "Windows Server license", payg: delta * hours };
    const windowsSpot = spotPrice(true);
    if (linuxSpot !== undefined && windowsSpot !== undefined && windowsSpot >= linuxSpot) {
      software.spot = (windowsSpot - linuxSpot) * hours;
    } else {
      delete compute.spot;
    }
    parts.push(software);
  }
  return parts;
}

async function diskParts(draft: Draft, count: number, lookup: Lookup): Promise<RatePart[]> {
  const { values } = draft;
  const attached = draft.service.id !== "disk";
  if (attached && values.osDisk === "Price separately") return [];
  const size = (attached ? values.osDisk : values.sku).split(" ")[0];
  const productName = DISK_PRODUCT[size.startsWith("P") ? "premium" : size.startsWith("E") ? "standard-ssd" : "standard-hdd"];
  const sku = `${size} ${attached ? "LRS" : values.replicas}`;
  const rows = await lookup("Storage", { productName });
  const disk = required(rows.filter((r) => r.meterName === `${sku} Disk` ||
    (r.skuName === sku && [`${size} Disk`, `${sku} Disks`].includes(r.meterName))), `${sku} disk`, MONTH);
  const part: RatePart = { label: `${sku} ${attached ? "OS disk" : "disk"}`, payg: disk.retailPrice * count };
  if (!attached) {
    const terms = commitments(disk, sameMeter(disk, rows), count);
    if (terms.ri1 || terms.ri3) Object.assign(part, terms, { flexible: true });
  }
  const parts = [part];
  const operations = Number(values.operations);
  if (!attached && operations > 0 && !size.startsWith("P")) {
    const ops = diskOperationsMeter(rows, size, values.replicas);
    if (!ops) throw new RateError(`No exact retail rate for ${sku} operations.`);
    const billed = billableDiskOperations(size, values.replicas, operations);
    parts.push({ label: `${sku} operations${billed < operations ? " · hourly cap applied" : ""}`, payg: ops.retailPrice * billed * count / 10000 });
  }
  return parts;
}

async function controlPlane(draft: Draft, count: number, lookup: Lookup): Promise<RatePart> {
  const { tier, hours } = draft.values;
  const label = `AKS ${tier} control plane`;
  if (tier === "Free") return { label, payg: 0 };
  const meterName = tier === "Premium" ? "Standard Long Term Support" : "Standard Uptime SLA";
  const meter = required(await lookup("Azure Kubernetes Service", { productName: "Azure Kubernetes Service", meterName }), label);
  return { label, payg: meter.retailPrice * count * Number(hours) };
}

async function appService({ values }: Draft, count: number, lookup: Lookup): Promise<RatePart[]> {
  const { sku, os, hours } = values;
  const tier = sku.startsWith("P") ? "Premium v3" : sku.startsWith("S") ? "Standard" : "Basic";
  const productName = `Azure App Service ${tier} Plan${os === "Linux" ? " - Linux" : ""}`;
  const rows = await lookup("Azure App Service", { productName });
  const label = `${sku} · ${os} App Service`;
  const sample = required(rows.filter((r) => r.skuName.replaceAll(" ", "") === sku &&
    (r.meterName.replaceAll(" ", "") === sku + "App" || (tier === "Basic" && os === "Linux" && r.meterName === sku))), label);
  const terms = commitments(sample, sameMeter(sample, rows), count);
  return [{ label, payg: sample.retailPrice * Number(hours) * count,
    flexible: tier === "Premium v3" || !!Object.keys(terms).length, ...terms }];
}

async function sqlDatabase({ values }: Draft, count: number, lookup: Lookup): Promise<RatePart[]> {
  const cores = Number(values.sku.split("_").at(-1));
  const zone = values.zone === "Yes";
  const hours = Number(values.hours) * count;
  const product = "SQL Database Single/Elastic Pool General Purpose - ";
  const rows = await lookup("SQL Database", { productName: product + "Compute Gen5" });
  const parts: RatePart[] = [];
  // Use the per-vCore listing first. Azure also publishes size-specific PAYG
  // prices, whose embedded savings-plan rate is still per vCore.
  for (const zonal of zone ? [false, true] : [false]) {
    const label = zonal ? "SQL zone redundancy" : `SQL compute · ${cores} vCores`;
    const meter = zonal ? "Zone Redundancy vCore" : "vCore";
    const sku = zonal ? "vCore ZR Zone Redundancy" : "vCore";
    const coreSku = (n: number) => `${n} vCore${zonal ? " Zone Redundancy" : ""}`;
    const consumption = rows.filter((r) => r.type === "Consumption" && r.meterName === meter && HOUR.test(r.unitOfMeasure));
    const perCore = [coreSku(1), sku].find((name) => consumption.some((r) => r.skuName === name));
    const sample = required(consumption.filter((r) => r.skuName === (perCore ?? coreSku(cores))), label);
    const reservations = rows.filter((r) => r.skuName === sku && r.meterName === meter);
    parts.push({ label, flexible: true, payg: sample.retailPrice * hours * (perCore ? cores : 1), ...commitments(sample, reservations, count, cores) });
  }
  if (zone) {
    for (const term of ["ri1", "ri3", "sp1", "sp3"] as const) {
      if (parts.some((part) => part[term] == null)) for (const part of parts) delete part[term];
    }
  }
  const meterName = `General Purpose${zone ? " Zone Redundancy" : ""} Data Stored`;
  const storage = required(await lookup("SQL Database", { productName: product + "Storage", meterName }), meterName, /^1 GB\/Month$/i);
  parts.push({ label: "SQL data storage", payg: storage.retailPrice * Number(values.storage) * count });
  if (values.license !== "Azure Hybrid Benefit") {
    const license = required(await lookup("SQL Database", { productName: product + "SQL License", meterName: "vCore" }, "global"), "SQL license");
    const terms = commitments(license, [], count, cores);
    parts.push({ label: "SQL license", payg: license.retailPrice * cores * hours, ...terms,
      ...(terms.sp1 || terms.sp3 ? { flexible: true } : {}) });
  }
  return parts;
}

export async function computeRates(draft: Draft, lookup: Lookup): Promise<RatePart[]> {
  const count = Number(draft.quantity);
  switch (draft.service.id) {
    case "vm":
    case "aks": {
      const aks = draft.service.id === "aks";
      const machines = count * (aks ? Number(draft.values.nodes) : 1);
      const parts = await vmParts(draft, machines, lookup);
      if (aks) parts.push(await controlPlane(draft, count, lookup));
      return [...parts, ...await diskParts(draft, machines, lookup)];
    }
    case "disk": return diskParts(draft, count, lookup);
    case "app": return appService(draft, count, lookup);
    case "sql": return sqlDatabase(draft, count, lookup);
    default: throw new RateError("No compute pricing rule for this service.");
  }
}
