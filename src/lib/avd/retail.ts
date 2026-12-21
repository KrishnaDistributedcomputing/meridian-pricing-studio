import "server-only";
import { queryPrices, type RetailItem } from "@/lib/azure/client";
import { REGIONS, regionLabel } from "@/lib/azure/regions";
import { GUIDE_REGION, type Rates, type RetailCard } from "./model";

export const DEFAULT_AVD_REGION = GUIDE_REGION;
const regions = new Set(REGIONS.filter(r => r.geography !== "Global").map(r => r.id));
export const isAvdRegion = (region: string) => regions.has(region);

// The route only exposes messages built from these fixed meter names and known regions.
export class AvdPriceError extends Error {}

const sources = [
  ["D8s v5 compute", "serviceName eq 'Virtual Machines' and armSkuName eq 'Standard_D8s_v5'"],
  ["P10 LRS disk", "serviceName eq 'Storage' and productName eq 'Premium SSD Managed Disks' and meterName eq 'P10 LRS Disk'"],
] as const;
const optionalSources = [
  ["Premium Files", "serviceName eq 'Storage' and productName eq 'Premium Files' and meterName eq 'Premium LRS Provisioned'"],
  ["Azure Files provisioned v2", "serviceName eq 'Storage' and productName eq 'Azure Files Provisioned v2' and skuName eq 'SSD LRS'"],
  ["AVD per-user access", "serviceName eq 'Windows Virtual Desktop' and productName eq 'Azure Virtual Desktop'"],
] as const;

const validPrice = (value?: number): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

export function pickAvdRates(rows: RetailItem[], region = DEFAULT_AVD_REGION): Rates {
  if (!isAvdRegion(region)) throw new AvdPriceError("Choose an Azure region for AVD.");
  const regional = rows.filter(r => r.currencyCode === "CAD" && r.armRegionName === region && r.tierMinimumUnits === 0);
  function find(product: string, name: string, unit: string, reservation = false) {
    const found = regional.filter(r => r.productName === product && r.meterName === name && r.unitOfMeasure === unit &&
      (reservation ? r.type === "Reservation" && r.reservationTerm === "1 Year" : r.type === "Consumption"));
    return found.length === 1 && validPrice(found[0].retailPrice) ? found[0] : undefined;
  }
  function required(product: string, name: string, unit: string, reservation = false) {
    const row = find(product, name, unit, reservation);
    if (!row) throw new AvdPriceError(
      "Azure has no unique CAD price for " + name + (reservation ? " (1-year reservation)" : "") + " in " + regionLabel(region) + ".",
    );
    return row;
  }
  const vm = "Virtual Machines Dsv5 Series";
  const base = required(vm, "D8s v5", "1 Hour");
  const plans = base.savingsPlan?.filter(p => p.term === "1 Year");
  const savings = plans?.length === 1 ? plans[0].retailPrice : undefined;
  if (!validPrice(savings)) throw new AvdPriceError("The D8s v5 1-year savings plan price is unavailable in " + regionLabel(region) + ".");

  // Some regions only publish infrastructure rates. Never copy user prices
  // from another region, or treat a partly priced plan as a complete option.
  const apps = find("Azure Virtual Desktop", "App Hosting App Users", "1/Month")?.retailPrice;
  const desktop = find("Azure Virtual Desktop", "Desktop & App Hosting Desktop and App Users", "1/Month")?.retailPrice;
  const files = find("Premium Files", "Premium LRS Provisioned", "1 GB/Month")?.retailPrice;
  const filesV2 = "Azure Files Provisioned v2";
  const storage = find(filesV2, "SSD LRS Provisioned Storage", "1 GiB/Hour")?.retailPrice;
  const iops = find(filesV2, "SSD LRS Provisioned IOPS", "1/Hour")?.retailPrice;
  const throughput = find(filesV2, "SSD LRS Provisioned Throughput MiBPS", "1/Hour")?.retailPrice;
  const v2 = storage && iops && throughput ? { storage, iops, throughput } : undefined;
  if (!files && !v2) throw new AvdPriceError(
    "No complete CAD rates for FSLogix profiles on Premium Files or Azure Files provisioned v2 in " + regionLabel(region) + ".",
  );
  return {
    payg: base.retailPrice,
    reserved: required(vm, "D8s v5", "1 Hour", true).retailPrice / 8760,
    savings,
    disk: required("Premium SSD Managed Disks", "P10 LRS Disk", "1/Month").retailPrice,
    ...(files ? { files } : {}),
    ...(apps ? { apps } : {}),
    ...(desktop ? { desktop } : {}),
    ...(v2 ? { v2 } : {}),
  };
}

export async function avdRetail(region = DEFAULT_AVD_REGION, bundle?: () => ReturnType<typeof queryPrices>): Promise<RetailCard> {
  if (!isAvdRegion(region)) throw new AvdPriceError("Choose an Azure region for AVD.");
  async function lookup(label: string, filter: string) {
    const result = await queryPrices({ filter: "armRegionName eq '" + region + "' and " + filter, currency: "CAD", maxPages: 1 })
      .catch(() => undefined);
    if (!result || result.source === "stale" || !Number.isFinite(Date.parse(result.fetchedAt))) {
      throw new AvdPriceError("Unable to verify current " + label + " rates for " + regionLabel(region) + ". Try refreshing.");
    }
    return result;
  }
  // A fixed demo request can supply all of its desktop meters in one response.
  const results = bundle ? [await bundle()] : await Promise.all([
    Promise.all(sources.map(([name, filter]) => lookup(name, filter))),
    Promise.all(optionalSources.map(([name, filter]) => lookup(name, filter).catch(() => undefined))),
  ]).then(([required, optional]) => [...required, ...optional.filter(r => r !== undefined)]);
  if (results.some(r => r.source === "stale" || !Number.isFinite(Date.parse(r.fetchedAt)))) {
    throw new AvdPriceError("Current AVD prices are unavailable.");
  }
  const rates = pickAvdRates(results.flatMap(r => r.items), region);
  const externalAvailable = rates.apps !== undefined && rates.desktop !== undefined;
  return {
    region, rates, externalAvailable,
    ...(!externalAvailable && { warning: "External AVD access prices are incomplete for " + regionLabel(region) +
      ". Only configurations with prices for all active user types can be estimated." }),
    pricedAt: new Date(Math.min(...results.map(r => Date.parse(r.fetchedAt)))).toISOString(),
    cached: results.some(r => r.source === "cache"),
  };
}
