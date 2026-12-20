import "server-only";
import { queryPrices, type RetailItem } from "@/lib/azure/client";
import type { Rates, RetailCard } from "./model";

const scope = "armRegionName eq 'canadacentral' and ";
const filters = [
  "serviceName eq 'Virtual Machines' and armSkuName eq 'Standard_D8s_v5'",
  "serviceName eq 'Storage' and productName eq 'Premium SSD Managed Disks' and meterName eq 'P10 LRS Disk'",
  "serviceName eq 'Storage' and productName eq 'Premium Files' and meterName eq 'Premium LRS Provisioned'",
  "serviceName eq 'Storage' and productName eq 'Azure Files Provisioned v2' and skuName eq 'SSD LRS'",
  "serviceName eq 'Windows Virtual Desktop' and productName eq 'Azure Virtual Desktop'",
];

export function pickAvdRates(rows: RetailItem[]): Rates {
  function meter(product: string, name: string, unit: string, reservation = false) {
    const found = rows.filter(r => r.currencyCode === "CAD" && r.armRegionName === "canadacentral" &&
      r.productName === product && r.meterName === name && r.tierMinimumUnits === 0 && r.unitOfMeasure === unit &&
      (reservation ? r.type === "Reservation" && r.reservationTerm === "1 Year" : r.type === "Consumption"));
    if (found.length !== 1 || !Number.isFinite(found[0].retailPrice) || found[0].retailPrice <= 0) {
      throw new Error("Unresolved AVD rate");
    }
    return found[0];
  }
  const vm = "Virtual Machines Dsv5 Series";
  const base = meter(vm, "D8s v5", "1 Hour");
  const savings = base.savingsPlan?.find(p => p.term === "1 Year")?.retailPrice;
  if (!savings || !Number.isFinite(savings) || savings < 0) throw new Error("No AVD savings plan");
  return {
    payg: base.retailPrice,
    reserved: meter(vm, "D8s v5", "1 Hour", true).retailPrice / 8760,
    savings,
    disk: meter("Premium SSD Managed Disks", "P10 LRS Disk", "1/Month").retailPrice,
    files: meter("Premium Files", "Premium LRS Provisioned", "1 GB/Month").retailPrice,
    apps: meter("Azure Virtual Desktop", "App Hosting App Users", "1/Month").retailPrice,
    desktop: meter("Azure Virtual Desktop", "Desktop & App Hosting Desktop and App Users", "1/Month").retailPrice,
    v2: {
      storage: meter("Azure Files Provisioned v2", "SSD LRS Provisioned Storage", "1 GiB/Hour").retailPrice,
      iops: meter("Azure Files Provisioned v2", "SSD LRS Provisioned IOPS", "1/Hour").retailPrice,
      throughput: meter("Azure Files Provisioned v2", "SSD LRS Provisioned Throughput MiBPS", "1/Hour").retailPrice,
    },
  };
}

export async function avdRetail(): Promise<RetailCard> {
  const results = await Promise.all(filters.map(filter => queryPrices({ filter: scope + filter, currency: "CAD", maxPages: 1 })));
  if (results.some(r => r.source === "stale")) throw new Error("Expired rates");
  return {
    rates: pickAvdRates(results.flatMap(r => r.items)),
    pricedAt: new Date(Math.min(...results.map(r => Date.parse(r.fetchedAt)))).toISOString(),
    cached: results.some(r => r.source === "cache"),
  };
}
