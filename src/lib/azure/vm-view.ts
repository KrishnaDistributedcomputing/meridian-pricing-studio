import "server-only";

import { queryPrices, type RetailItem } from "./client";
import { splitVmBooks, vmPriceCube, vmRetailRows } from "./resolve";
import { medianRate, type VmRates } from "../vm/market";
import { escapeOData } from "./url";
import { computeDetail, getVmSpec, similarSpecs, whyThisVm, type VmSpec } from "../vm/specs";
import { regionById } from "./regions";

export type ModelRates = VmRates & { devtest?: number };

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
    items = vmRetailRows(cube.items, sku, currency);
    source = cube.source;
    fetchedAt = cube.fetchedAt;
  } catch {
    source = "unavailable";
  }
  const regions = aggregate(items);
  const focus = regions.find((row) => row.region === region);
  const linuxPrices = regions.map((row) => row.linux.payg).filter((price): price is number => price != null).sort((a, b) => a - b);
  const min = linuxPrices[0] ?? null;
  const max = linuxPrices.at(-1) ?? null;
  const median = medianRate(linuxPrices);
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
    const books = splitVmBooks(vmRetailRows(result.items, spec.sku, currency, region));
    hourly = books.linux.standard.payg;
    windows = books.windows.standard.payg;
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
  const map = new Map<string, RetailItem[]>();
  for (const item of items) {
    const id = item.armRegionName.toLowerCase();
    const group = map.get(id) ?? [];
    group.push(item);
    map.set(id, group);
  }
  return Array.from(map, ([region, group]) => {
    const known = regionById(region);
    const location = group[0].location || known.name;
    const { linux, windows } = splitVmBooks(group);
    return {
      region, name: location, geography: known.geography, location,
      linux: { ...linux.standard, devtest: linux.devtest?.payg },
      windows: { ...windows.standard, devtest: windows.devtest?.payg },
    };
  }).sort((a, b) => (a.linux.payg ?? Number.POSITIVE_INFINITY) - (b.linux.payg ?? Number.POSITIVE_INFINITY));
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
