import { meterLabel } from "@/lib/catalog-labels";
import "server-only";

import { randomUUID } from "node:crypto";
import { describeCurrentLine, describeDisk, osLabel } from "../describe";
import { billableDiskOperations, diskOperationsMeter, performanceLimits, DISK_PRODUCT, DISK_SERIES_LABEL, type DiskSeries, type Redundancy } from "../disks";
import { regionLabel } from "./regions";
import { retailTiers, validPlans } from "./retail-rates";
import { transferMeter } from "./transfer";
import { decodeSku } from "../vm/decode";
import { bookHas, costLine, tieredCost } from "../pricing/engine";
import {
  emptyBook,
  emptyPrices,
  HOURS_PER_MONTH,
  type BomComponent,
  type BomLine,
  type FxSource,
  type PriceBook,
  type PriceSet,
  type PriceSource,
  type PricingModel,
  type RiBilling,
} from "../pricing/types";
import { queryPrices, retailFailureMessage, type RetailItem } from "./client";
import { escapeOData } from "./url";
import { matchReservation, RESERVABLE_SERVICES, reservationTerms, type ReservationTerms } from "./reservations";

export type WorkDraft = Record<string, unknown> & { kind?: string };

export type QuoteResult = {
  lines: BomLine[];
  warnings: string[];
  unitsPerUsd: number;
  fxSource: FxSource;
};

const REFERENCE_VMS: Record<string, PriceBook> = {
  "USD|canadacentral|Standard_D4s_v5": {
    unit: "hour",
    payg: 0.214,
    sp1: 0.1456484,
    sp3: 0.0976054,
    low: 0.0428,
    ri1: 1157,
    ri3: 2221,
  },
};

// Keep the oldest contributing rate timestamp and the least fresh source
// across a composite line, including its storage and network charges.
type PriceRows = Awaited<ReturnType<typeof queryPrices>>;
type QuoteContext = { warnings: string[]; source: "live" | "cache" | "stale"; fetchedAt?: string; regional?: PriceRows };

export async function quoteDrafts(drafts: WorkDraft[], currency: string, workers: 1 | 2 = 1,
  regional?: ReadonlyMap<WorkDraft, PriceRows>): Promise<QuoteResult> {
  const fx = await unitsPerUsd(currency);
  const warnings: string[] = [];
  const lines: BomLine[] = new Array(drafts.length);
  let cursor = 0;
  async function worker() {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= drafts.length) return;
      try {
        const context: QuoteContext = { warnings, source: "live", regional: regional?.get(drafts[index]) };
        const line = await quoteDraft(drafts[index], currency, context);
        if (line.priceSource === "live") line.priceSource = context.source;
        if (context.fetchedAt) line.pricedAt = context.fetchedAt;
        if (context.source === "stale") warnings.push(`${line.role}: a stale Azure rate was used. Refresh before quoting.`);
        if (costLine(line, { eaDiscountPct: 0, hybridBenefit: false, devTest: false }).unpriced) {
          warnings.push(`${line.role}: the ${line.model} price is incomplete. Review the region and commitment.`);
        }
        lines[index] = line;
      } catch (error) {
        warnings.push(retailFailureMessage(error));
        lines[index] = unpricedLine(drafts[index], currency, retailFailureMessage(error));
      }
    }
  }
  // Independent meters may finish out of order. Keep input positions intact
  // for architecture tags and caps on outbound retail requests in the client.
  await Promise.all(Array.from({ length: Math.min(workers, drafts.length) }, () => worker()));
  return { lines, warnings, unitsPerUsd: fx.unitsPerUsd, fxSource: fx.source };
}

export async function unitsPerUsd(currency: string, query = queryPrices): Promise<{ unitsPerUsd: number; source: FxSource; fetchedAt?: string }> {
  if (!currency || currency === "USD") return { unitsPerUsd: 1, source: "identity" };
  try {
    const filter =
      "serviceName eq 'Virtual Machines' and armRegionName eq 'eastus' and armSkuName eq 'Standard_D2s_v5' and priceType eq 'Consumption'";
    const [usd, local] = await Promise.all([
      query({ filter, currency: "USD", maxPages: 1, ttlMs: 24 * 60 * 60 * 1000 }),
      query({ filter, currency, maxPages: 1, ttlMs: 24 * 60 * 60 * 1000 }),
    ]);
    if (usd.source === "stale" || local.source === "stale") return { unitsPerUsd: 1, source: "unavailable" };
    const usdRate = linuxHourly(vmRetailRows(usd.items, "Standard_D2s_v5", "USD", "eastus"));
    const localRate = linuxHourly(vmRetailRows(local.items, "Standard_D2s_v5", currency, "eastus"));
    if (usdRate && localRate) return {
      unitsPerUsd: localRate / usdRate, source: "live",
      fetchedAt: Date.parse(usd.fetchedAt) < Date.parse(local.fetchedAt) ? usd.fetchedAt : local.fetchedAt,
    };
  } catch {
    return { unitsPerUsd: 1, source: "unavailable" };
  }
  return { unitsPerUsd: 1, source: "unavailable" };
}

async function quoteDraft(draft: WorkDraft, currency: string, context: QuoteContext): Promise<BomLine> {
  const kind = text(draft.kind, "meter");
  switch (kind) {
    case "vm":
      return quoteVm(draft, currency, context);
    case "aks":
      return quoteAks(draft, currency, context);
    case "disk":
      return quoteDiskLine(draft, currency, context);
    case "cassandra":
      return quoteCassandra(draft, currency, context);
    case "redis":
      return quoteRedis(draft, currency, context);
    case "bandwidth":
      return quoteBandwidth(draft, currency, context);
    case "storage":
      return quoteStorage(draft, currency, context);
    default:
      return quoteMeter(draft, currency, context);
  }
}

async function quoteVm(draft: WorkDraft, currency: string, context: QuoteContext): Promise<BomLine> {
  const region = regionOf(draft);
  const sku = text(draft.sku, "Standard_D4s_v5");
  const os = text(draft.os, "linux");
  const model = modelOf(draft.model);
  const riBilling = billingOf(draft.riBilling);
  const quantity = num(draft.quantity, 1);
  const hours = num(draft.hoursPerMonth, HOURS_PER_MONTH);
  const items = await vmItems(sku, region, currency, context);
  const books = splitVmBooks(items);
  const windows = os === "windows" || os === "windows-ahb";
  const hybrid = os !== "linux" && (typeof draft.hybridBenefit === "boolean"
    ? draft.hybridBenefit : os === "windows-ahb" || os === "sql");
  // A SQL VM is only modeled with both server licences covered by the customer.
  // Removing the benefit must never leave a Linux-only price on a licensed VM.
  let prices: PriceSet = windows ? books.windows : os === "linux" ? books.linux
    : os === "sql" ? { standard: emptyBook(), ahb: books.linux.standard } : emptyPrices();
  const reference = os === "linux" || (windows && hybrid) ? referenceBook(currency, region, sku) : null;
  let source: PriceSource = "live";
  // A published reservation may be the only rate returned for this size.
  // Never replace that live commitment with an unrelated reference amount.
  const available = (set: PriceSet) => [set.standard, set.ahb, set.devtest].some(book =>
    bookHas(book, model) || bookHas(book, "payg") || bookHas(book, "ri-1") || bookHas(book, "ri-3"));
  if (!available(prices) && reference) {
    prices = windows ? { standard: emptyBook(), ahb: reference } : { standard: reference };
    source = "reference";
    context.warnings.push(`Showing a stored reference rate for ${sku} in ${regionLabel(region)} because the live price did not return.`);
  }
  if (!available(prices)) source = "unpriced";
  const components: BomComponent[] = [];
  const disks = Array.isArray(draft.disks) ? draft.disks : [];
  for (const disk of disks) {
    if (!disk || typeof disk !== "object") continue;
    const record = disk as WorkDraft;
    components.push(
      ...(await diskParts({
        region,
        currency,
        series: seriesOf(record.series),
        size: text(record.size, "P10"),
        redundancy: redundancyOf(record.redundancy),
        count: num(record.count, 1),
        operations: num(record.operations, 0),
        snapshotGb: num(record.snapshotGb, 0),
        iops: record.iops, throughputMbps: record.throughputMbps,
        context,
      })),
    );
  }
  const egress = draft.egress && typeof draft.egress === "object" ? (draft.egress as WorkDraft) : null;
  if (egress && num(egress.gb, 0) > 0) {
    components.push(
      await bandwidthComponent({
        region,
        currency,
        mode: text(egress.mode, "internet"),
        gb: num(egress.gb, 0),
        destination: text(egress.destination, ""),
        context,
      }),
    );
  }
  const recovery = siteRecoveryOf(draft, region);
  if (recovery) {
    components.push(...(await siteRecoveryParts({ ...recovery, sourceRegion: region, disks, currency, context })));
  }
  return describeCurrentLine(baseLine({
    kind: "vm",
    serviceName: "Virtual Machines",
    serviceFamily: "Compute",
    role: text(draft.role, `${quantity} × ${sku}`),
    group: text(draft.group, "Compute"),
    notes: text(draft.notes, ""),
    region,
    quantity,
    hoursPerMonth: hours,
    model,
    riBilling,
    hybridBenefit: hybrid,
    spec: "",
    sku,
    prices,
    components,
    pricedCurrency: currency,
    priceSource: source,
    draft,
  }));
}

async function quoteAks(draft: WorkDraft, currency: string, context: QuoteContext): Promise<BomLine> {
  const region = regionOf(draft);
  const sku = text(draft.sku, "Standard_D4s_v5");
  const nodes = num(draft.nodes, 3);
  const clusters = num(draft.clusters, 1);
  const os = text(draft.os, "linux");
  const model = modelOf(draft.model);
  const tier = text(draft.tier, "standard").toLowerCase();
  const vm = await quoteVm(
    { ...draft, kind: "vm", quantity: nodes, disks: [], egress: undefined, role: "nodes" },
    currency,
    context,
  );
  const disk = (draft.osDisk && typeof draft.osDisk === "object" ? draft.osDisk : { series: "premium", size: "P20", redundancy: "LRS" }) as WorkDraft;
  const components: BomComponent[] = [
    {
      ...componentFromLine(vm, `${nodes} × ${sku} nodes`),
      quantity: nodes,
      followParent: true,
    },
  ];
  components.push(
    ...(await diskParts({
      region,
      currency,
      series: seriesOf(disk.series),
      size: text(disk.size, "P20"),
      redundancy: redundancyOf(disk.redundancy),
      count: num(disk.count, nodes),
      operations: 0,
      context,
    })),
  );
  // Automatic adds a per-vCPU charge to every pool, even when the shared
  // control plane was already included on a different line.
  const includeFee = draft.includeClusterFee !== false && tier !== "free";
  if (includeFee || tier === "automatic") {
    const fees = await safeQuery(
      `serviceName eq 'Azure Kubernetes Service' and armRegionName eq '${escapeOData(region)}'`,
      currency, context,
    );
    const fee = (meter: string, label: string, count: number, hours: number): BomComponent => {
      const rates = fees.filter(item => item.serviceName === "Azure Kubernetes Service" && item.armRegionName === region &&
        item.type === "Consumption" && item.meterName === meter && item.unitOfMeasure === "1 Hour");
      const [rate] = retailTiers(rates);
      return {
        id: randomUUID(), label, serviceName: "Azure Kubernetes Service",
        spec: rate ? `${meter} × ${count}` : `${meter} rate unavailable in ${regionLabel(region)}`,
        prices: { standard: { unit: "hour", payg: rate?.price } }, quantity: count, hoursPerMonth: hours,
        model: "payg", riBilling: "monthly", followParent: false,
      };
    };
    if (includeFee) {
      const meter = tier === "automatic" ? "Automatic Hosted Control Plane"
        : tier === "premium" ? "Standard Long Term Support" : "Standard Uptime SLA";
      components.unshift(fee(meter, "AKS cluster", clusters, HOURS_PER_MONTH));
    }
    if (tier === "automatic") {
      const vmSize = decodeSku(sku);
      const category = vmSize ? automaticClass(vmSize.family) : undefined;
      components.push(fee(category ? `Automatic ${category}` : "Unknown Automatic VM class", "AKS Automatic vCPUs",
        nodes * (vmSize?.vcpus ?? 1), vm.hoursPerMonth));
    }
  }
  return baseLine({
    kind: "aks",
    serviceName: "Azure Kubernetes Service",
    serviceFamily: "Containers",
    role: text(draft.role, "AKS node pool"),
    group: text(draft.group, "Kubernetes"),
    notes: text(draft.notes, ""),
    region,
    quantity: 1,
    hoursPerMonth: num(draft.hoursPerMonth, HOURS_PER_MONTH),
    model,
    riBilling: billingOf(draft.riBilling),
    hybridBenefit: vm.hybridBenefit,
    spec: `${tierLabel(tier)} · ${clusters} cluster${clusters === 1 ? "" : "s"} · ${nodes} × ${sku.replace(/^Standard_/, "")} (${osLabel(os)}) · ${text(disk.size, "P20")} OS disks`,
    sku,
    prices: emptyPrices(),
    components,
    pricedCurrency: currency,
    priceSource: vm.priceSource,
    draft,
  });
}

function automaticClass(family: string) {
  if (/^(DC|EC)/.test(family)) return "Confidential Compute";
  switch (family[0]) {
    case "A": case "B": case "D": return "General Purpose";
    case "E": case "G": case "M": return "Memory Optimized";
    case "F": return "Compute Optimized";
    case "H": return "High Performance Compute";
    case "L": return "Storage Optimized";
    case "N": return "GPU Accelerated";
  }
}

async function quoteDiskLine(draft: WorkDraft, currency: string, context: QuoteContext): Promise<BomLine> {
  const region = regionOf(draft);
  const series = seriesOf(draft.series);
  const size = text(draft.size, "P10");
  const redundancy = redundancyOf(draft.redundancy);
  const count = num(draft.count ?? draft.quantity, 1);
  const components = await diskParts({
    region,
    currency,
    series,
    size,
    redundancy,
    count,
    operations: num(draft.operations, 0),
    snapshotGb: num(draft.snapshotGb, 0),
    iops: draft.iops, throughputMbps: draft.throughputMbps,
    context,
  });
  return baseLine({
    kind: "disk",
    serviceName: "Storage",
    serviceFamily: "Storage",
    role: text(draft.role, `${DISK_SERIES_LABEL[series]} ${size}`),
    group: text(draft.group, "Storage"),
    notes: text(draft.notes, ""),
    region,
    quantity: 1,
    hoursPerMonth: HOURS_PER_MONTH,
    model: "payg",
    riBilling: "monthly",
    hybridBenefit: false,
    spec: components.map((part) => part.spec).filter(Boolean).join("; "),
    sku: null,
    prices: emptyPrices(),
    components,
    pricedCurrency: currency,
    priceSource: components.some((part) => part.prices.standard.payg != null) ? "live" : "unpriced",
    draft,
  });
}

type DiskPartInput = {
  region: string;
  currency: string;
  series: DiskSeries;
  size: string;
  redundancy: Redundancy;
  count: number;
  operations: number;
  snapshotGb?: number;
  iops?: unknown;
  throughputMbps?: unknown;
  context: QuoteContext;
};

async function diskParts(input: DiskPartInput): Promise<BomComponent[]> {
  const { series } = input;
  const provisioned = series === "premium-v2" || series === "ultra";
  const snapshotGb = input.snapshotGb ?? 0;
  if (provisioned && snapshotGb <= 0) return [await provisionedDisk(input)];
  // Premium v2 and Ultra use incremental snapshots billed on Standard HDD.
  const product = provisioned ? DISK_PRODUCT["standard-hdd"] : DISK_PRODUCT[series];
  const items = await safeQuery(
    `serviceName eq 'Storage' and armRegionName eq '${escapeOData(input.region)}' and productName eq '${escapeOData(product)}'`,
    input.currency,
    input.context,
    2,
  );
  const meterName = `${input.size} ${input.redundancy} Disk`;
  const regional = items.filter(item => item.armRegionName === input.region && item.serviceName === "Storage" && item.productName === product);
  const disks = regional.filter(item => item.meterName === meterName && item.unitOfMeasure === "1/Month");
  const rates = retailTiers(disks.filter(item => item.type === "Consumption"));
  const book: PriceBook = rates.length === 1 && rates[0].price > 0
    ? { unit: "month", payg: rates[0].price, ...reservationTerms(matchReservation(disks[0], disks)) }
    : emptyBook("month");
  const parts: BomComponent[] = provisioned ? [await provisionedDisk(input)] : [
    {
      id: randomUUID(),
      label: `${input.count} × ${input.size}`,
      serviceName: "Storage",
      spec: describeDisk({
        count: input.count,
        series: input.series,
        size: input.size,
        redundancy: input.redundancy,
        operations: input.operations,
        snapshotGb: input.snapshotGb,
      }),
      prices: { standard: book },
      quantity: input.count,
      hoursPerMonth: HOURS_PER_MONTH,
      model: "payg",
      riBilling: "monthly",
      followParent: false,
    },
  ];
  if (input.operations > 0 && (input.series === "standard-ssd" || input.series === "standard-hdd")) {
    const ops = diskOperationsMeter(regional, input.size, input.redundancy);
    const charged = billableDiskOperations(input.size, input.redundancy, input.operations, input.count);
    parts.push({
      id: randomUUID(),
      label: "Disk operations",
      serviceName: "Storage",
      spec: `${charged.toLocaleString("en-US")} billed operations across all disks` +
        (input.series === "standard-ssd" ? " assuming even hourly usage" : ""),
      prices: { standard: { unit: "usage", payg: ops?.retailPrice, usage: charged / 10_000 } },
      quantity: 1,
      hoursPerMonth: HOURS_PER_MONTH,
      model: "payg",
      riBilling: "monthly",
      followParent: false,
    });
  }
  if (snapshotGb > 0) {
    const snaps = regional.filter(item => item.skuName === `Snapshots ${input.redundancy}` &&
      item.unitOfMeasure === "1 GB/Month" && item.type === "Consumption");
    parts.push({
      id: randomUUID(),
      label: "Snapshots",
      serviceName: "Storage",
      spec: `${snapshotGb} GiB${provisioned ? " incremental on Standard HDD" : ""}`,
      prices: { standard: metersToBook(snaps, snapshotGb) },
      quantity: 1,
      hoursPerMonth: HOURS_PER_MONTH,
      model: "payg",
      riBilling: "monthly",
      followParent: false,
    });
  }
  return parts;
}

async function provisionedDisk(input: DiskPartInput): Promise<BomComponent> {
  const ultra = input.series === "ultra";
  const label = ultra ? "Ultra Disks" : "Premium SSD v2";
  const product = ultra ? label : "Azure Premium SSD v2";
  const sku = `${ultra ? "Ultra" : "Premium"} ${input.redundancy}`;
  const items = await safeQuery(
    `serviceName eq 'Storage' and armRegionName eq '${escapeOData(input.region)}' and productName eq '${product}'`,
    input.currency, input.context, 2,
  );
  const rates = (meter: string, unit: string) => retailTiers(items.filter(item =>
    item.serviceName === "Storage" && item.armRegionName === input.region && item.productName === product &&
    item.skuName === sku && item.meterName === `${sku} Provisioned ${meter}` &&
    item.type === "Consumption" && item.unitOfMeasure === unit));
  const capacity = rates("Capacity", "1 GiB/Hour");
  const iopsRates = rates("IOPS", "1/Hour");
  const throughputRates = rates("Throughput (MBps)", "1/Hour");
  const gb = Number(input.size);
  const defaults = performanceLimits(input.series, gb, 0);
  const iops = input.iops == null ? defaults.minIops : Number(input.iops);
  const mbps = input.throughputMbps == null ? defaults.minMbps : Number(input.throughputMbps);
  const limits = performanceLimits(input.series, gb, iops);
  const valid = [gb, iops, mbps].every(Number.isInteger) && gb >= limits.minGiB && gb <= limits.maxGiB &&
    iops >= limits.minIops && iops <= limits.maxIops && mbps >= limits.minMbps && mbps <= limits.maxMbps;
  const complete = capacity.length === 1 && capacity[0].price > 0 && iopsRates.length && throughputRates.length &&
    (ultra || (iopsRates.length > 1 && throughputRates.length > 1));
  const book: PriceBook = valid && complete
    ? { unit: "hour", payg: capacity[0].price * gb + tieredCost(iops, iopsRates) + tieredCost(mbps, throughputRates) }
    : emptyBook();
  return {
    id: randomUUID(),
    label,
    serviceName: "Storage",
    spec: valid ? `${input.count} × ${gb} GiB ${label} ${input.redundancy} · ${iops} IOPS and ${mbps} MB/s each`
      : `Check capacity, IOPS and throughput for ${label}`,
    prices: { standard: book },
    quantity: input.count,
    hoursPerMonth: HOURS_PER_MONTH,
    model: "payg",
    riBilling: "monthly",
    followParent: false,
  };
}

async function quoteCassandra(draft: WorkDraft, currency: string, context: QuoteContext): Promise<BomLine> {
  const region = regionOf(draft);
  const sku = text(draft.sku, "Standard_D32s_v4");
  const nodes = num(draft.quantity, 3);
  const hours = num(draft.hoursPerMonth, HOURS_PER_MONTH);
  const skuName = sku.replace(/^Standard_/, "");
  const items = await safeQuery(
    `serviceName eq 'Azure Managed Instance for Apache Cassandra' and armRegionName eq '${escapeOData(region)}' and skuName eq '${escapeOData(skuName)}'`,
    currency,
    context,
    2,
  );
  const compute = items.find((item) => /compute/i.test(item.productName) && item.type === "Consumption" && skuLoose(item, sku));
  const storage = items.find((item) => /storage|disk|data stored/i.test(`${item.productName} ${item.meterName}`) && item.type === "Consumption");
  const diskCount = num(draft.disksPerNode, 2);
  const diskGb = num(draft.diskGb, 1024);
  const components: BomComponent[] = [
    {
      id: randomUUID(),
      label: "Cassandra compute",
      serviceName: "Azure Managed Instance for Apache Cassandra",
      spec: compute ? compute.meterName : `${sku} compute price was not published in ${regionLabel(region)}`,
      prices: { standard: compute ? { unit: "hour", payg: compute.retailPrice } : emptyBook() },
      quantity: nodes,
      hoursPerMonth: hours,
      model: "payg",
      riBilling: "monthly",
      followParent: false,
    },
  ];
  if (storage) {
    components.push({
      id: randomUUID(),
      label: "Cassandra storage",
      serviceName: "Azure Managed Instance for Apache Cassandra",
      spec: `${diskCount} data disks × ${diskGb} GiB on each of ${nodes} nodes`,
      prices: { standard: { unit: unitOf(storage.unitOfMeasure), payg: storage.retailPrice, usage: diskGb } },
      quantity: nodes * diskCount,
      hoursPerMonth: hours,
      model: "payg",
      riBilling: "monthly",
      followParent: false,
    });
  } else if (diskCount > 0) {
    components.push(
      ...(await diskParts({
        region,
        currency,
        series: "premium",
        size: "P30",
        redundancy: "LRS",
        count: nodes * diskCount,
        operations: 0,
        context,
      })),
    );
  }
  return baseLine({
    kind: "cassandra",
    serviceName: "Azure Managed Instance for Apache Cassandra",
    serviceFamily: "Databases",
    role: text(draft.role, "Cassandra cluster"),
    group: text(draft.group, "Data"),
    notes: text(draft.notes, ""),
    region,
    quantity: 1,
    hoursPerMonth: hours,
    model: "payg",
    riBilling: "monthly",
    hybridBenefit: false,
    spec: `${nodes} × ${sku.replaceAll("_", " ")} · ${diskCount} data disks per node`,
    sku,
    prices: emptyPrices(),
    components,
    pricedCurrency: currency,
    priceSource: compute ? "live" : "unpriced",
    draft: { ...draft, quantity: nodes },
  });
}

export function redisRates(regional: RetailItem[],ha: boolean) {
  const isHa = (item: RetailItem) => /high availability|\bha\b/i.test(item.meterName);
  const consumption = regional.filter(item => item.type === "Consumption");
  const dedicated = ha && consumption.some(isHa);
  const selected = consumption.filter(item => isHa(item) === dedicated);
  const rates = retailTiers(selected);
  const chosen = rates.length === 1 && rates[0].price > 0 ? selected[0] : undefined;
  const book: PriceBook = chosen
    ? { unit: "hour", payg: chosen.retailPrice, ...reservationTerms(matchReservation(chosen, regional)) }
    : emptyBook();
  const pair = ha && !dedicated;
  return { book, pair, chosen };
}

async function quoteRedis(draft: WorkDraft, currency: string, context: QuoteContext): Promise<BomLine> {
  const region = regionOf(draft);
  const tier = text(draft.tier, "Balanced");
  const sku = text(draft.sku, "B10").toUpperCase();
  const instances = num(draft.quantity, 1);
  const ha = Boolean(draft.ha);
  const model = modelOf(draft.model);
  const product =
    tier === "Memory Optimized"
      ? "Azure Managed Redis - Memory Optimized"
      : tier === "Compute Optimized"
        ? "Azure Managed Redis - Compute Optimized"
        : tier === "Flash Optimized"
          ? "Azure Managed Redis - Flash Optimized"
          : "Azure Managed Redis - Balanced";
  const items = await safeQuery(
    `serviceName eq 'Redis Cache' and armRegionName eq '${escapeOData(region)}' and productName eq '${escapeOData(product)}' and skuName eq '${escapeOData(sku)}'`,
    currency,
    context,
    2,
  );
  // One reservation must cover the same SKU and meter as one billed node
  // (or one HA pair when a dedicated pair price exists).
  const regional = items.filter(item => item.serviceName === "Redis Cache" && item.armRegionName === region &&
    item.productName === product && item.skuName.toUpperCase() === sku && item.unitOfMeasure === "1 Hour");
  const {book,pair,chosen} = redisRates(regional,ha);
  return baseLine({
    kind: "redis",
    serviceName: "Azure Managed Redis",
    serviceFamily: "Databases",
    role: text(draft.role, `Redis ${sku}`),
    group: text(draft.group, "Cache"),
    notes: text(draft.notes, ""),
    region,
    quantity: pair ? instances * 2 : instances,
    hoursPerMonth: num(draft.hoursPerMonth, HOURS_PER_MONTH),
    model: model === "spot" || model === "low" || model.startsWith("sp-") ? "payg" : model,
    riBilling: billingOf(draft.riBilling),
    hybridBenefit: false,
    spec: `${product.replace("Azure Managed Redis - ", "")} ${sku}${ha ? " · high availability" : ""}${pair ? " · priced as a primary and replica because no separate HA meter was published" : ""}`,
    sku,
    prices: { standard: book },
    components: [],
    pricedCurrency: currency,
    priceSource: chosen ? "live" : "unpriced",
    draft: { ...draft, quantity: instances, unitsPerInstance: pair ? 2 : 1 },
  });
}

async function quoteBandwidth(draft: WorkDraft, currency: string, context: QuoteContext): Promise<BomLine> {
  const region = regionOf(draft);
  const component = await bandwidthComponent({
    region,
    currency,
    mode: text(draft.mode, "internet"),
    gb: num(draft.gb ?? draft.usage, 100),
    destination: text(draft.destination, ""),
    context,
  });
  return baseLine({
    kind: "bandwidth",
    serviceName: "Bandwidth",
    serviceFamily: "Networking",
    role: text(draft.role, "Outbound data transfer"),
    group: text(draft.group, "Networking"),
    notes: text(draft.notes, ""),
    region,
    quantity: 1,
    hoursPerMonth: HOURS_PER_MONTH,
    model: "payg",
    riBilling: "monthly",
    hybridBenefit: false,
    spec: component.spec,
    sku: null,
    prices: emptyPrices(),
    components: [component],
    pricedCurrency: currency,
    priceSource: component.prices.standard.payg != null || component.prices.standard.tiers ? "live" : "unpriced",
    draft,
  });
}

async function bandwidthComponent(input: {
  region: string;
  currency: string;
  mode: string;
  gb: number;
  destination: string;
  context: QuoteContext;
}): Promise<BomComponent> {
  const inter = input.mode === "inter-region";
  const target = transferMeter(input.region, inter ? input.destination : undefined);
  const items = target ? await safeQuery(
    `serviceName eq 'Bandwidth' and armRegionName eq '${escapeOData(target.scope ?? input.region)}' and productName eq '${escapeOData(target.productName)}' and meterName eq '${escapeOData(target.meterName)}'`,
    input.currency, input.context, 2,
  ) : [];
  const meters = items.filter(item => item.serviceName === "Bandwidth" && item.type === "Consumption" &&
    item.armRegionName === (target?.scope ?? input.region) && item.unitOfMeasure === "1 GB" &&
    item.meterName === target?.meterName && item.productName === target.productName);
  const book = metersToBook(meters, input.gb);
  const where = input.destination ? ` to ${input.destination}` : "";
  return {
    id: randomUUID(),
    label: inter ? "Inter-region transfer" : "Internet egress",
    serviceName: "Bandwidth",
    spec: `${inter ? "Inter-region transfer" : "Internet via Microsoft network"}, ${input.gb} GB outbound from ${regionLabel(input.region)}${where}`,
    prices: { standard: book },
    quantity: 1,
    hoursPerMonth: HOURS_PER_MONTH,
    model: "payg",
    riBilling: "monthly",
    followParent: false,
  };
}

async function quoteStorage(draft: WorkDraft, currency: string, context: QuoteContext): Promise<BomLine> {
  const region = regionOf(draft);
  const tier = text(draft.access, "Hot");
  const redundancy = blobRedundancy(draft.redundancy);
  const gb = num(draft.gb, 1000);
  const items = suppliedRates(context, currency) ?? await safeQuery(
    `serviceName eq 'Storage' and armRegionName eq '${escapeOData(region)}' and productName eq 'General Block Blob v2'`,
    currency,
    context,
    3,
  );
  const stored = items.filter(item => item.serviceName === "Storage" && item.productName === "General Block Blob v2" &&
    item.armRegionName === region && item.unitOfMeasure === "1 GB/Month" &&
    item.meterName === `${tier} ${redundancy} Data Stored` && item.type === "Consumption");
  const book = metersToBook(stored, gb);
  return baseLine({
    kind: "storage",
    serviceName: "Storage",
    serviceFamily: "Storage",
    role: text(draft.role, `${tier} blob storage`),
    group: text(draft.group, "Storage"),
    notes: text(draft.notes, ""),
    region,
    quantity: 1,
    hoursPerMonth: HOURS_PER_MONTH,
    model: "payg",
    riBilling: "monthly",
    hybridBenefit: false,
    spec: `${gb.toLocaleString("en-US")} GB ${tier} ${redundancy} blob`,
    sku: null,
    prices: { standard: book },
    components: [],
    pricedCurrency: currency,
    priceSource: stored.length ? "live" : "unpriced",
    draft,
  });
}

// Only exact, server-selected meter or storage rows can be preloaded. Both
// resolvers below still match the regional service, product and meter.
function suppliedRates(context: QuoteContext, currency: string) {
  const rates = context.regional;
  if (!rates || rates.source === "stale") return;
  context.source = rates.source;
  context.fetchedAt = rates.fetchedAt;
  return rates.items.filter(item => item.currencyCode === currency);
}

async function quoteMeter(draft: WorkDraft, currency: string, context: QuoteContext): Promise<BomLine> {
  const region = retailRegion(draft.region);
  const serviceName = text(draft.serviceName, "");
  const filters = [
    serviceName ? `serviceName eq '${escapeOData(serviceName)}'` : "",
    region ? `armRegionName eq '${escapeOData(region)}'` : "",
    text(draft.productName) ? `productName eq '${escapeOData(text(draft.productName))}'` : text(draft.productIncludes) ? `contains(productName, '${escapeOData(text(draft.productIncludes))}')` : "",
    text(draft.meterName) ? `meterName eq '${escapeOData(text(draft.meterName))}'` : text(draft.meterIncludes) ? `contains(meterName, '${escapeOData(text(draft.meterIncludes))}')` : "",
    text(draft.skuEquals) ? `skuName eq '${escapeOData(text(draft.skuEquals))}'` : text(draft.sku) ? `contains(skuName, '${escapeOData(text(draft.sku))}')` : text(draft.skuIncludes) ? `contains(skuName, '${escapeOData(text(draft.skuIncludes))}')` : "",
    text(draft.meterId) ? `meterId eq '${escapeOData(text(draft.meterId))}'` : "",
  ].filter(Boolean);
  const items = focusMeters(suppliedRates(context, currency) ??
    (filters.length ? await safeQuery(filters.join(" and "), currency, context, 3) : []), draft);
  const usage = num(draft.usage, 1);
  const hours = num(draft.hoursPerMonth, HOURS_PER_MONTH);
  const quantity = num(draft.quantity, 1);
  const model = modelOf(draft.model);
  const consumption = items.filter((item) => item.type === "Consumption");
  const book = metersToBook(consumption, usage);
  const sample = consumption[0] ?? items.find(item => item.type === "Reservation") ?? items[0];
  // Fabric reservations use a different product from the equivalent hourly pool.
  // Keep the comparison on the same provisioned CUs, without summing workload meters.
  if (sample?.serviceName === "Microsoft Fabric" && sample.productName === "Fabric Capacity Reservation" &&
      sample.meterName === "Fabric Capacity CU" && sample.type === "Reservation") {
    const pool = await safeQuery(
      `serviceName eq 'Microsoft Fabric' and armRegionName eq '${escapeOData(sample.armRegionName)}' and productName eq 'Fabric Capacity' and meterName eq 'Compute Pool Capacity Usage CU'`,
      currency, context, 1,
    );
    const hourly = pool.filter(row => row.type === "Consumption" && row.serviceName === "Microsoft Fabric" &&
      row.armRegionName === sample.armRegionName && row.currencyCode === currency && row.productName === "Fabric Capacity" &&
      row.meterName === "Compute Pool Capacity Usage CU" && row.unitOfMeasure === "1 Hour");
    if (hourly.length !== 1 || hourly[0].tierMinimumUnits !== 0 || !Number.isFinite(hourly[0].retailPrice) || hourly[0].retailPrice <= 0) {
      return unpricedLine(draft, currency, "The equivalent Fabric capacity hourly rate is unavailable.");
    }
    book.unit = "hour";
    book.payg = hourly[0].retailPrice;
  }
  // The sized zone-redundancy meter is an add-on. The template represents a
  // complete database. A user adding just the surcharge keeps the raw meter.
  const bundled = draft.includeBaseCompute === true && sample?.serviceName === "SQL Database" &&
    sample.meterName === "Zone Redundancy vCore" && /^\d+ vCore Zone Redundancy$/.test(sample.skuName);
  if (draft.includeBaseCompute === true && !bundled) return unpricedLine(draft, currency, "No matching zone redundancy rate was returned.");
  if (bundled) {
    const sku = sample.skuName.replace(" Zone Redundancy", "");
    const base = await safeQuery(
      `serviceName eq 'SQL Database' and armRegionName eq '${escapeOData(sample.armRegionName)}' and productName eq '${escapeOData(sample.productName)}' and skuName eq '${escapeOData(sku)}' and meterName eq 'vCore'`,
      currency, context, 1,
    );
    const compute = base.filter(item => item.type === "Consumption" && item.skuName === sku && item.meterName === "vCore" &&
      item.productName === sample.productName && item.serviceName === sample.serviceName && item.armRegionName === sample.armRegionName);
    const rates = metersToBook(compute, usage);
    if (rates.payg == null || book.payg == null || rates.unit !== "hour" || book.unit !== "hour") {
      return unpricedLine(draft, currency, "Both base SQL compute and zone redundancy rates are required.");
    }
    book.payg += rates.payg;
    for (const term of ["sp1", "sp3"] as const) {
      const rate = rates[term];
      const addon = book[term];
      if (rate != null && addon != null) book[term] = rate + addon;
      else delete book[term];
    }
  }
  Object.assign(book, sample ? reservationTerms(matchReservation(sample, items, bundled)) : {});
  if (sample && book.unit === "hour" && book.rim == null && book.ri1 == null && book.ri3 == null && RESERVABLE_SERVICES.has(sample.serviceName)) {
    Object.assign(book, await lookupReservations(sample, currency, context, bundled));
  }
  const dev = bundled ? [] : items.filter((item) => item.type === "DevTestConsumption");
  return baseLine({
    kind: text(draft.kind, "meter"),
    serviceName: sample?.serviceName || serviceName || "Azure service",
    serviceFamily: sample?.serviceFamily || text(draft.serviceFamily, "Other"),
    role: text(draft.role, sample ? `${sample.productName} · ${sample.meterName}` : "Azure meter"),
    group: text(draft.group, sample?.serviceFamily || "Other"),
    notes: text(draft.notes, ""),
    region: region === "Global" ? "global" : /^Zone [1-4]$/.test(region) ? region.replace(" ", "").toLowerCase() : region || sample?.armRegionName || "global",
    quantity,
    hoursPerMonth: hours,
    model,
    riBilling: billingOf(draft.riBilling),
    hybridBenefit: draft.hybridBenefit === true ? true : draft.hybridBenefit === false ? false : null,
    spec: sample
      ? [sample.productName, sample.skuName, bundled ? "Base compute + zone redundancy" : meterLabel(sample.skuName, sample.meterName), sample.unitOfMeasure,
        sample.serviceName === "SQL Database" && sample.productName.endsWith("General Purpose - Compute Gen5")
          ? "Excludes SQL licence, storage and backups" : ""].filter((part, index, parts) => part && parts.indexOf(part) === index).join(" · ")
      : "No matching retail meter was returned for this configuration",
    sku: sample?.armSkuName || text(draft.sku) || null,
    prices: { standard: book, devtest: dev.length ? metersToBook(dev, usage) : undefined },
    components: [],
    pricedCurrency: currency,
    priceSource: items.length ? "live" : "unpriced",
    draft,
  });
}

/** Reservations sold under another SKU or product than the meter (per-vCore SQL, Foundry PTU). */
async function lookupReservations(sample: RetailItem, currency: string, context: QuoteContext, bundled: boolean): Promise<ReservationTerms> {
  const base = `serviceName eq '${escapeOData(sample.serviceName)}' and armRegionName eq '${escapeOData(sample.armRegionName)}' and priceType eq 'Reservation'`;
  const byProduct = await safeQuery(`${base} and productName eq '${escapeOData(sample.productName)}'`, currency, context, 1);
  const matched = matchReservation(sample, byProduct, bundled);
  if (matched.length) return reservationTerms(matched);
  const byMeter = await safeQuery(`${base} and meterName eq '${escapeOData(sample.meterName)}'`, currency, context, 1);
  return reservationTerms(matchReservation(sample, byMeter, bundled));
}

/** Site Recovery settings on a VM draft: replicate to another region, with the data that changes each month per VM. */
export function siteRecoveryOf(draft: WorkDraft, sourceRegion: string): { targetRegion: string; changeGb: number } | null {
  const raw = draft.siteRecovery && typeof draft.siteRecovery === "object" ? (draft.siteRecovery as WorkDraft) : null;
  const targetRegion = raw ? text(raw.targetRegion, "").toLowerCase() : "";
  if (!targetRegion || targetRegion === sourceRegion) return null;
  return { targetRegion, changeGb: Math.max(0, num(raw?.changeGb, SITE_RECOVERY_CHANGE_GB)) };
}

/** Changed data replicated per VM each month when the sheet does not say: a modest steady-state churn. */
export const SITE_RECOVERY_CHANGE_GB = 50;

/**
 * Azure Site Recovery for Azure VMs: the per-VM protected-instance fee, managed replica disks in
 * the target region (same type and size as the source), and inter-region transfer of changed data.
 * Failover compute is only billed during a failover or test, so it is not a running cost here.
 */
async function siteRecoveryParts(input: {
  sourceRegion: string;
  targetRegion: string;
  changeGb: number;
  disks: unknown[];
  currency: string;
  context: QuoteContext;
}): Promise<BomComponent[]> {
  const items = await safeQuery(
    `serviceName eq 'Azure Site Recovery' and armRegionName eq '${escapeOData(input.sourceRegion)}' and meterName eq 'VM Replicated to Azure'`,
    input.currency,
    input.context,
    1,
  );
  const rates = retailTiers(items.filter(item => item.serviceName === "Azure Site Recovery" &&
    item.armRegionName === input.sourceRegion && item.meterName === "VM Replicated to Azure" &&
    item.type === "Consumption" && item.unitOfMeasure === "1/Month"));
  const fee = rates.length === 1 && rates[0].price > 0 ? rates[0].price : undefined;
  if (!fee) input.context.warnings.push(`Site Recovery did not return a price in ${regionLabel(input.sourceRegion)}.`);
  const parts: BomComponent[] = [
    {
      id: randomUUID(),
      label: "Site Recovery protected instance",
      serviceName: "Azure Site Recovery",
      spec: `Azure Site Recovery · VM replicated to Azure (${regionLabel(input.targetRegion)}) · per VM per month`,
      prices: { standard: fee ? { unit: "month", payg: fee, usage: 1 } : emptyBook("month") },
      quantity: 1,
      hoursPerMonth: HOURS_PER_MONTH,
      model: "payg",
      riBilling: "monthly",
      followParent: false,
      perUnit: true,
    },
  ];
  for (const disk of input.disks) {
    if (!disk || typeof disk !== "object") continue;
    const record = disk as WorkDraft;
    const replicas = await diskParts({
      region: input.targetRegion,
      currency: input.currency,
      series: seriesOf(record.series),
      size: text(record.size, "P10"),
      redundancy: redundancyOf(record.redundancy),
      count: num(record.count, 1),
      operations: 0,
      iops: record.iops, throughputMbps: record.throughputMbps,
      context: input.context,
    });
    for (const replica of replicas) {
      parts.push({ ...replica, label: `Replica ${replica.label}`, spec: `${replica.spec} · Site Recovery replica in ${regionLabel(input.targetRegion)}`, prices: { standard: { ...replica.prices.standard, ri1: undefined, ri3: undefined } } });
    }
  }
  if (input.changeGb > 0) {
    const transfer = await bandwidthComponent({
      region: input.sourceRegion,
      currency: input.currency,
      mode: "inter-region",
      gb: input.changeGb,
      destination: regionLabel(input.targetRegion),
      context: input.context,
    });
    parts.push({ ...transfer, label: "Site Recovery replication", spec: `${transfer.spec} · ${input.changeGb} GB of changed data per VM`, perUnit: true });
  }
  return parts;
}

type MeterSearch = { query?: string; serviceName?: string; productName?: string; region?: string; currency: string };

/**
 * Same lookup, plus when Microsoft's answer was fetched. List prices change at most a few times a month,
 * so a lookup is served from the cache for a day before Meridian asks Microsoft again.
 */
export async function searchMetersWithAge(input: MeterSearch): Promise<{ items: RetailItem[]; fetchedAt: string | null; source: "live" | "cache" | "stale" | "none" }> {
  const query = (input.query ?? "").trim();
  const serviceName = (input.serviceName ?? "").trim();
  const productName = (input.productName ?? "").trim();
  const region = retailRegion(input.region?.toLowerCase());
  const parts = [
    serviceName ? `serviceName eq '${escapeOData(serviceName)}'` : "",
    productName ? `productName eq '${escapeOData(productName)}'` : "",
    region ? `armRegionName eq '${escapeOData(region)}'` : "",
    query ? `(contains(meterName, '${escapeOData(query)}') or contains(productName, '${escapeOData(query)}') or contains(skuName, '${escapeOData(query)}') or contains(armSkuName, '${escapeOData(query)}') or contains(serviceName, '${escapeOData(query)}'))` : "",
  ].filter(Boolean);
  if (!parts.length) return { items: [], fetchedAt: null, source: "none" };
  const result = await queryPrices({ filter: parts.join(" and "), currency: input.currency, maxPages: 2, ttlMs: 24 * 60 * 60 * 1000 });
  // Group complete tier ladders before limiting the number of displayed catalog rows.
  const items = result.items.filter(item => item.currencyCode === input.currency &&
    (!region || item.armRegionName?.trim().toLowerCase() === region.toLowerCase()) &&
    (!serviceName || item.serviceName === serviceName) && (!productName || item.productName === productName));
  return { items, fetchedAt: result.fetchedAt, source: result.source };
}

export async function vmPriceCube(sku: string, currency: string): Promise<{ items: RetailItem[]; fetchedAt: string; source: string }> {
  const safeSku = escapeOData(sku);
  const result = await queryPrices({
    filter: `serviceName eq 'Virtual Machines' and armSkuName eq '${safeSku}'`,
    currency,
    maxPages: 8,
    ttlMs: 6 * 60 * 60 * 1000,
  });
  return result;
}

async function vmItems(sku: string, region: string, currency: string, context: QuoteContext): Promise<RetailItem[]> {
  const rows = await safeQuery(
    `serviceName eq 'Virtual Machines' and armRegionName eq '${escapeOData(region)}' and armSkuName eq '${escapeOData(sku)}'`,
    currency, context, 3,
  );
  return vmRetailRows(rows, sku, currency, region);
}

function vmTier(item: RetailItem) {
  const name = `${item.skuName} ${item.meterName}`;
  return /spot/i.test(name) ? "spot" : /low priority/i.test(name) ? "low" : "standard";
}

// The same retail meter can be shared across regions. Do not treat a region's
// primary-meter flag as a proxy for availability in the requested region.
export function vmRetailRows(items: RetailItem[], sku: string, currency: string, region?: string): RetailItem[] {
  const byModel = new Map<string, RetailItem | null>();
  for (const item of items) {
    const location = item.armRegionName?.toLowerCase();
    if (!location || (region && location !== region.toLowerCase()) || item.currencyCode !== currency ||
      item.serviceName !== "Virtual Machines" || item.armSkuName?.toLowerCase() !== sku.toLowerCase() ||
      !/^1[ /]Hour$/i.test(item.unitOfMeasure) || item.tierMinimumUnits !== 0 ||
      !Number.isFinite(item.retailPrice) || item.retailPrice <= 0 ||
      !["Reservation", "Consumption", "DevTestConsumption"].includes(item.type)) continue;
    const name = `${item.productName} ${item.skuName} ${item.meterName}`;
    if (/spot[ _-]*(?:plus|\+)/i.test(name) || (/promo/i.test(name) && !/promo/i.test(sku))) continue;
    const key = [location, /windows/i.test(item.productName), vmTier(item), item.type, item.reservationTerm].join("|");
    const previous = byModel.get(key);
    if (previous === null) continue;
    if (previous && previous.retailPrice !== item.retailPrice) {
      byModel.set(key, null);
      continue;
    }
    const plans = [...(previous?.savingsPlan ?? []), ...(item.savingsPlan ?? [])];
    byModel.set(key, plans.length ? { ...item, savingsPlan: plans } : item);
  }
  return [...byModel.values()].filter((item): item is RetailItem => item !== null).map(item => {
    if (!item.savingsPlan) return item;
    return { ...item, savingsPlan: validPlans(item.savingsPlan) };
  });
}

export function splitVmBooks(items: RetailItem[]): { linux: PriceSet; windows: PriceSet } {
  const linux = bookForOs(items, "linux");
  const windows = bookForOs(items, "windows");
  // VM commitments cover infrastructure only. Windows software remains
  // payable for actual runtime unless the customer explicitly selects AHB.
  const { payg, ri1, ri3, sp1, sp3 } = linux.standard;
  const standard = windows.standard;
  for (const field of ["ri1", "ri3", "sp1", "sp3"] as const) delete standard[field];
  if (payg != null && standard.payg != null && standard.payg >= payg) {
    Object.assign(standard, { ri1, ri3, sp1, sp3, commitmentLicenseHourly: standard.payg - payg });
  }
  return { linux, windows: { standard, ahb: linux.standard, devtest: windows.devtest } };
}

function bookForOs(items: RetailItem[], os: "linux" | "windows"): PriceSet {
  const mine = items.filter((item) => (os === "windows" ? /windows/i.test(item.productName) : !/windows/i.test(item.productName)));
  const standard = emptyBook();
  const devtest = emptyBook();
  for (const item of mine) {
    const tier = vmTier(item);
    if (item.type === "Reservation" && tier === "standard") {
      if (item.reservationTerm === "1 Year") standard.ri1 = item.retailPrice;
      if (item.reservationTerm === "3 Years") standard.ri3 = item.retailPrice;
    } else if (item.type === "DevTestConsumption" && tier === "standard") {
      devtest.payg = item.retailPrice;
    } else if (item.type === "DevTestConsumption" && tier === "spot") {
      devtest.spot = item.retailPrice;
    } else if (item.type === "Consumption" && tier === "spot") {
      standard.spot = item.retailPrice;
    } else if (item.type === "Consumption" && tier === "low") {
      standard.low = item.retailPrice;
    } else if (item.type === "Consumption" && tier === "standard") {
      standard.payg = item.retailPrice;
      for (const plan of item.savingsPlan ?? []) {
        if (plan.term === "1 Year") standard.sp1 = plan.retailPrice;
        if (plan.term === "3 Years") standard.sp3 = plan.retailPrice;
      }
    }
  }
  return { standard, devtest: devtest.payg != null || devtest.spot != null ? devtest : undefined };
}

function metersToBook(items: RetailItem[], usage: number): PriceBook {
  const tiers = retailTiers(items);
  if (!tiers.length) return emptyBook("usage");
  if (tiers.length > 1) return { unit: "usage", tiers, usage, payg: tiers[0].price };
  const book = bookFromRate({ ...items[0], savingsPlan: items.flatMap(item => item.savingsPlan ?? []) });
  if (book.unit === "usage" || book.unit === "month") book.usage = usage;
  return book;
}

function bookFromRate(item: RetailItem): PriceBook {
  const book: PriceBook = { unit: unitOf(item.unitOfMeasure), payg: item.retailPrice };
  // SQL GP Gen5 sized meters publish a PAYG total but savings plans per vCore.
  // DC-series meters, for example, already include all cores in the plan rate.
  const sized = item.serviceName === "SQL Database" && item.productName.endsWith("General Purpose - Compute Gen5")
    ? item.skuName.match(/^(\d+) vCore(?: Zone Redundancy)?$/) : null;
  for (const plan of validPlans(item.savingsPlan ?? [])) {
    const rate = plan.retailPrice * (sized ? Number(sized[1]) : 1);
    if (sized && rate > item.retailPrice) continue;
    if (plan.term === "1 Year") book.sp1 = rate;
    if (plan.term === "3 Years") book.sp3 = rate;
  }
  return book;
}

function unitOf(unitOfMeasure: string): PriceBook["unit"] {
  const value = unitOfMeasure.toLowerCase();
  if (value.includes("hour")) return "hour";
  if (value.includes("/day") || value.includes("day")) return "day";
  if (value.includes("month")) return "month";
  return "usage";
}

function focusMeters(items: RetailItem[], draft: WorkDraft): RetailItem[] {
  const meterName = text(draft.meterName);
  const skuEquals = text(draft.skuEquals);
  const region = retailRegion(draft.region);
  const service = text(draft.serviceName);
  const product = text(draft.productName);
  let pool = items.filter(item => (!region || item.armRegionName === region) &&
    (!service || item.serviceName === service) && (!product || item.productName === product));
  if (service === "Log Analytics" && draft.meterIncludes === "Data Ingestion" && !meterName) {
    pool = pool.filter(item => item.meterName === "Analytics Logs Data Ingestion");
  }
  if (meterName) pool = pool.filter((item) => item.meterName === meterName);
  if (service === "API Management" && /^(Basic|Standard|Premium) v2 Unit$/.test(meterName)) {
    pool = pool.filter(row => row.productName === "API Management" && row.skuName === meterName.slice(0, -5) &&
      row.type === "Consumption" && row.tierMinimumUnits === 0 && /^1[ /]Hour$/.test(row.unitOfMeasure) &&
      Number.isFinite(row.retailPrice) && row.retailPrice > 0);
  }
  if (skuEquals) pool = pool.filter((item) => item.skuName === skuEquals || item.armSkuName === skuEquals);
  if (new Set(pool.map(item => item.armRegionName)).size > 1) return [];
  return pool;
}

function linuxHourly(items: RetailItem[]): number | null {
  const match = items.find((item) => item.type === "Consumption" && !/windows|spot|low priority/i.test(`${item.productName} ${item.skuName} ${item.meterName}`));
  return match ? match.retailPrice : null;
}

function referenceBook(currency: string, region: string, sku: string): PriceBook | null {
  return REFERENCE_VMS[`${currency}|${region}|${sku}`] ?? null;
}

async function safeQuery(filter: string, currency: string, context: QuoteContext, maxPages = 2): Promise<RetailItem[]> {
  try {
    const result = await queryPrices({ filter, currency, maxPages, ttlMs: 6 * 60 * 60 * 1000 });
    if (result.items.length) {
      if (context.source === "live" || result.source === "stale") context.source = result.source;
      if (!context.fetchedAt || result.fetchedAt < context.fetchedAt) context.fetchedAt = result.fetchedAt;
    }
    return result.items.filter(item => item.currencyCode === currency);
  } catch (error) {
    context.warnings.push(retailFailureMessage(error));
    return [];
  }
}

function componentFromLine(line: BomLine, label: string): BomComponent {
  return {
    id: randomUUID(),
    label,
    serviceName: line.serviceName,
    spec: line.spec,
    prices: line.prices,
    quantity: line.quantity,
    hoursPerMonth: line.hoursPerMonth,
    model: line.model,
    riBilling: line.riBilling,
    followParent: false,
  };
}

function baseLine(input: Omit<BomLine, "id" | "pricedAt"> & { draft: WorkDraft }): BomLine {
  return { ...input, id: randomUUID(), pricedAt: new Date().toISOString(), draft: input.draft };
}

function unpricedLine(draft: WorkDraft, currency: string, reason: string): BomLine {
  return baseLine({
    kind: text(draft.kind, "meter"),
    serviceName: text(draft.serviceName, "Azure service"),
    serviceFamily: text(draft.serviceFamily, "Other"),
    role: text(draft.role, "Unpriced line"),
    group: text(draft.group, ""),
    notes: text(draft.notes, ""),
    region: text(draft.region, "canadacentral"),
    quantity: num(draft.quantity, 1),
    hoursPerMonth: num(draft.hoursPerMonth, HOURS_PER_MONTH),
    model: modelOf(draft.model),
    riBilling: billingOf(draft.riBilling),
    hybridBenefit: null,
    spec: reason,
    sku: text(draft.sku) || null,
    prices: emptyPrices(),
    components: [],
    pricedCurrency: currency,
    priceSource: "unpriced",
    draft,
  });
}

function skuLoose(item: RetailItem, sku: string): boolean {
  const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const needle = compact(sku.replace(/^standard_/i, ""));
  if (!needle) return false;
  return [item.skuName, item.meterName, item.armSkuName ?? ""].some((value) => compact(value).includes(needle));
}

function tierLabel(tier: string): string {
  if (tier === "free") return "Free tier";
  if (tier === "automatic") return "Automatic";
  if (tier === "premium") return "Premium tier (LTS)";
  return "Standard tier";
}

function retailRegion(value: unknown): string {
  const region = text(value);
  // Saved sheets use compact location IDs. The Azure retail API requires
  // the exact, case-sensitive geographical pricing zone for ExpressRoute.
  if (/^zone[1-4]$/.test(region)) return "Zone " + region.slice(-1);
  return region.toLowerCase() === "global" ? "Global" : region;
}

function regionOf(draft: WorkDraft): string {
  const region = text(draft.region, "canadacentral").toLowerCase();
  return /^[a-z0-9]+$/.test(region) ? region : "canadacentral";
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim().slice(0, 240) : fallback;
}

function num(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function modelOf(value: unknown): PricingModel {
  const model = text(value, "payg");
  if (model === "ri-1m" || model === "ri-1" || model === "ri-3" || model === "sp-1" || model === "sp-3" || model === "spot" || model === "low" || model === "payg") return model;
  return "payg";
}

function billingOf(value: unknown): RiBilling {
  return value === "upfront" ? "upfront" : "monthly";
}

function seriesOf(value: unknown): DiskSeries {
  const series = text(value, "premium");
  if (series === "standard-ssd" || series === "standard-hdd" || series === "premium-v2" || series === "ultra" || series === "premium") return series;
  return "premium";
}

function redundancyOf(value: unknown): Redundancy {
  return text(value).toUpperCase() === "ZRS" ? "ZRS" : "LRS";
}

function blobRedundancy(value: unknown): string {
  const name = text(value).toUpperCase();
  return name === "ZRS" || name === "GRS" || name === "RA-GRS" ? name : "LRS";
}

/** Regions whose catalog prices are loaded ahead of time, so the catalog opens without waiting on Microsoft. */
export const PREWARM_REGIONS = ["canadacentral", "eastus"] as const;

/**
 * Looks up every catalog service in the prewarm regions so its prices sit in the saved-price cache.
 * Lookups already cached are cheap; new ones go to Microsoft. Stops when the time budget runs out.
 */
export async function prewarmCatalogPrices(services: string[], budgetMs: number, concurrency = 4): Promise<{ checked: number; total: number }> {
  const started = Date.now();
  const jobs = PREWARM_REGIONS.flatMap((region) => services.map((serviceName) => ({ serviceName, region })));
  let next = 0;
  let checked = 0;
  const worker = async () => {
    while (next < jobs.length && Date.now() - started < budgetMs) {
      const job = jobs[next++];
      await searchMetersWithAge({ ...job, currency: "USD" }).catch(() => undefined);
      checked += 1;
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { checked, total: jobs.length };
}
