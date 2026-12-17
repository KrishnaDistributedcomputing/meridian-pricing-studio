import "server-only";

import { queryPrices, type RetailItem } from "./client";
import { vmPriceCube } from "./resolve";
import { escapeOData } from "./url";
import { computeDetail, getVmSpec, similarSpecs, whyThisVm, type VmSpec } from "../vm/specs";
import { regionById } from "./regions";

export type ModelRates = {
  payg?: number;
  spot?: number;
  low?: number;
  sp1?: number;
  sp3?: number;
  ri1?: number;
  ri3?: number;
  devtest?: number;
};

export type RegionRates = {
  region: string;
  name: string;
  geography: string;
  location: string;
  linux: ModelRates;
  windows: ModelRates;
};

export async function buildVmView(sku: string, currency: string, region: string) {
  const spec = getVmSpec(sku);
  let source = "live";
  let fetchedAt = new Date().toISOString();
  let items: RetailItem[] = [];
  try {
    const cube = await vmPriceCube(sku, currency);
    items = cube.items;
    source = cube.source;
    fetchedAt = cube.fetchedAt;
  } catch {
    source = "unavailable";
  }
  const regions = aggregate(items);
  const focus = regions.find((row) => row.region === region) ?? regions[0];
  const linuxPrices = regions.map((row) => row.linux.payg).filter((price): price is number => price != null).sort((a, b) => a - b);
  const min = linuxPrices[0] ?? null;
  const max = linuxPrices.at(-1) ?? null;
  const median = linuxPrices.length ? linuxPrices[Math.floor((linuxPrices.length - 1) / 2)] : null;
  const cheapest = regions.filter((row) => row.linux.payg != null).sort((a, b) => (a.linux.payg ?? 0) - (b.linux.payg ?? 0))[0];
  const priciest = regions.filter((row) => row.linux.payg != null).sort((a, b) => (b.linux.payg ?? 0) - (a.linux.payg ?? 0))[0];
  const alternatives = await Promise.all(similarSpecs(sku, 6).map((other) => alternative(other, region, currency, focus?.linux.payg)));
  const cheaper = alternatives.filter((row) => row.diffPct != null && row.diffPct < -0.03).sort((a, b) => (a.diffPct ?? 0) - (b.diffPct ?? 0))[0];
  return {
    spec: serializeSpec(spec),
    currency,
    region,
    source,
    fetchedAt,
    regions,
    focus,
    stats: {
      min,
      max,
      median,
      spreadPct: min && max ? (max - min) / min : null,
      cheapest: cheapest?.region ?? null,
      priciest: priciest?.region ?? null,
      regionCount: regions.filter((row) => row.linux.payg != null || row.windows.payg != null).length,
    },
    cheaper: cheaper ? { sku: cheaper.sku, diffPct: cheaper.diffPct } : null,
    alternatives,
  };
}

async function alternative(spec: VmSpec, region: string, currency: string, baseline: number | undefined) {
  let hourly: number | undefined;
  let windows: number | undefined;
  try {
    const result = await queryPrices({
      filter: `serviceName eq 'Virtual Machines' and armRegionName eq '${escapeOData(region)}' and armSkuName eq '${escapeOData(spec.sku)}' and priceType eq 'Consumption'`,
      currency,
      maxPages: 1,
      ttlMs: 12 * 60 * 60 * 1000,
    });
    hourly = result.items.find((item) => !/windows|spot|low priority/i.test(`${item.productName} ${item.skuName}`))?.retailPrice;
    windows = result.items.find((item) => /windows/i.test(item.productName) && !/spot|low priority/i.test(item.skuName))?.retailPrice;
  } catch {
    hourly = undefined;
  }
  return {
    sku: spec.sku,
    vcpus: spec.vcpus,
    memoryGiB: spec.memoryGiB,
    architecture: spec.architecture,
    why: whyThisVm(spec),
    linuxHourly: hourly ?? null,
    windowsHourly: windows ?? null,
    diffPct: hourly != null && baseline ? (hourly - baseline) / baseline : null,
  };
}

function aggregate(items: RetailItem[]): RegionRates[] {
  const map = new Map<string, RegionRates>();
  for (const item of items) {
    const id = item.armRegionName || "global";
    const known = regionById(id);
    const row = map.get(id) ?? {
      region: id,
      name: item.location || known.name,
      geography: known.geography,
      location: item.location || known.name,
      linux: {},
      windows: {},
    };
    const bucket = /windows/i.test(item.productName) ? row.windows : row.linux;
    const tier = /spot/i.test(`${item.skuName} ${item.meterName}`) ? "spot" : /low priority/i.test(`${item.skuName} ${item.meterName}`) ? "low" : "standard";
    if (item.type === "Reservation" && tier === "standard") {
      if (item.reservationTerm === "1 Year") bucket.ri1 = item.retailPrice;
      if (item.reservationTerm === "3 Years") bucket.ri3 = item.retailPrice;
    } else if (item.type === "DevTestConsumption" && tier === "standard") {
      bucket.devtest = item.retailPrice;
    } else if (item.type === "Consumption" && tier === "spot") bucket.spot = item.retailPrice;
    else if (item.type === "Consumption" && tier === "low") bucket.low = item.retailPrice;
    else if (item.type === "Consumption" && tier === "standard") {
      bucket.payg = item.retailPrice;
      for (const plan of item.savingsPlan ?? []) {
        if (plan.term === "1 Year") bucket.sp1 = plan.retailPrice;
        if (plan.term === "3 Years") bucket.sp3 = plan.retailPrice;
      }
    }
    map.set(id, row);
  }
  return [...map.values()].sort((a, b) => (a.linux.payg ?? Number.POSITIVE_INFINITY) - (b.linux.payg ?? Number.POSITIVE_INFINITY));
}

function serializeSpec(spec: VmSpec) {
  return {
    sku: spec.sku,
    vcpus: spec.vcpus,
    memoryGiB: spec.memoryGiB,
    memorySource: spec.memorySource,
    architecture: spec.architecture,
    generation: spec.generation,
    generationSource: spec.generationSource,
    gpus: spec.gpus,
    gpuName: spec.gpuName,
    gpuSource: spec.gpuSource,
    maxNics: spec.maxNics,
    rdma: spec.rdma,
    acceleratedNetworking: spec.acceleratedNetworking,
    networkSource: spec.networkSource,
    tempDiskGiB: spec.tempDiskGiB,
    tempSource: spec.tempSource,
    maxDataDisks: spec.maxDataDisks,
    premiumStorage: spec.premiumStorage,
    iops: spec.iops,
    throughputMiBps: spec.throughputMiBps,
    ioSource: spec.ioSource,
    chips: spec.decode.chips,
    family: spec.decode.familyLabel,
    familyBlurb: spec.decode.familyBlurb,
    computeClass: spec.computeClass,
    seriesTag: spec.seriesTag,
    computeNote: spec.computeNote,
    computeDetail: computeDetail(spec),
    advertisedVcpus: spec.advertisedVcpus,
    constrainedVcpus: spec.constrainedVcpus,
  };
}
