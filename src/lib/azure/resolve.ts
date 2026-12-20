import { meterLabel } from "@/lib/catalog-labels";
import "server-only";

import { randomUUID } from "node:crypto";
import { describeDisk, describeVm, osLabel } from "../describe";
import { DISK_PRODUCT, DISK_SERIES_LABEL, type DiskSeries, type Redundancy } from "../disks";
import { regionLabel } from "./regions";
import { transferMeter } from "./transfer";
import { costLine } from "../pricing/engine";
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
type QuoteContext = { warnings: string[]; source: "live" | "cache" | "stale"; fetchedAt?: string };

export async function quoteDrafts(drafts: WorkDraft[], currency: string, workers: 1 | 2 = 1): Promise<QuoteResult> {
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
        const context: QuoteContext = { warnings, source: "live" };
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

export async function unitsPerUsd(currency: string): Promise<{ unitsPerUsd: number; source: FxSource }> {
  if (!currency || currency === "USD") return { unitsPerUsd: 1, source: "identity" };
  try {
    const filter =
      "serviceName eq 'Virtual Machines' and armRegionName eq 'eastus' and armSkuName eq 'Standard_D2s_v5' and priceType eq 'Consumption'";
    const [usd, local] = await Promise.all([
      queryPrices({ filter, currency: "USD", maxPages: 1, ttlMs: 24 * 60 * 60 * 1000 }),
      queryPrices({ filter, currency, maxPages: 1, ttlMs: 24 * 60 * 60 * 1000 }),
    ]);
    const usdRate = linuxHourly(usd.items);
    const localRate = linuxHourly(local.items);
    if (usdRate && localRate) return { unitsPerUsd: localRate / usdRate, source: "live" };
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
  const selected = os === "windows" || os === "windows-ahb" || os === "sql" ? books.windows : books.linux;
  // A Linux fallback is only valid for Linux or an explicit Hybrid Benefit selection.
  const reference = os === "windows" ? null : referenceBook(currency, region, sku);
  let prices = selected;
  let source: PriceSource = "live";
  if (prices.standard.payg == null && prices.standard.ri1 == null && prices.ahb?.payg == null && reference) {
    prices = { standard: reference, ahb: os.startsWith("windows") || os === "sql" ? reference : undefined };
    source = "reference";
    context.warnings.push(`Showing a stored reference rate for ${sku} in ${regionLabel(region)} because the live price did not return.`);
  }
  if (prices.standard.payg == null && prices.standard.ri1 == null && prices.ahb?.payg == null) source = "unpriced";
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
  const hybrid = os === "windows-ahb" || os === "sql" ? true : os === "windows" ? false : false;
  return baseLine({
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
    spec: describeVm({
      quantity,
      sku,
      model,
      os,
      region,
      disks: disks.map((disk) => {
        const record = disk as WorkDraft;
        return { count: num(record.count, 1), size: text(record.size, "disk") };
      }),
      egress: egress ? { mode: text(egress.mode, "internet"), gb: num(egress.gb, 0), destination: text(egress.destination, "") } : undefined,
    }) + (recovery ? ` · Site Recovery to ${regionLabel(recovery.targetRegion)}` : ""),
    sku,
    prices: os === "linux" ? { standard: prices.standard, devtest: prices.devtest } : prices,
    components,
    pricedCurrency: currency,
    priceSource: source,
    draft,
  });
}

async function quoteAks(draft: WorkDraft, currency: string, context: QuoteContext): Promise<BomLine> {
  const region = regionOf(draft);
  const sku = text(draft.sku, "Standard_D4s_v5");
  const nodes = num(draft.nodes, 3);
  const clusters = num(draft.clusters, 1);
  const os = text(draft.os, "linux");
  const model = modelOf(draft.model);
  const tier = text(draft.tier, "standard");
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
  // The Free control plane has no SLA fee. FreeTierInfrastructureCost is a paid meter.
  if (draft.includeClusterFee !== false && tier !== "free") {
    components.unshift(await aksFee(region, currency, tier, clusters, context));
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
    hybridBenefit: os === "windows" ? false : null,
    spec: `${tierLabel(tier)} · ${clusters} cluster${clusters === 1 ? "" : "s"} · ${nodes} × ${sku.replace(/^Standard_/, "")} (${osLabel(os)}) · ${text(disk.size, "P20")} OS disks`,
    sku,
    prices: emptyPrices(),
    components,
    pricedCurrency: currency,
    priceSource: vm.priceSource,
    draft,
  });
}

async function aksFee(region: string, currency: string, tier: string, clusters: number, context: QuoteContext): Promise<BomComponent> {
  const items = await safeQuery(
    `serviceName eq 'Azure Kubernetes Service' and armRegionName eq '${escapeOData(region)}'`,
    currency,
    context,
  );
  const wanted =
    items.find((item) => item.type === "Consumption" && item.meterName ===
      (tier === "automatic" ? "Automatic Hosted Control Plane" : "Standard Uptime SLA"));
  const book = wanted ? bookFromRate(wanted) : emptyBook();
  return {
    id: randomUUID(),
    label: "AKS cluster",
    serviceName: "Azure Kubernetes Service",
    spec: wanted ? `${wanted.meterName} × ${clusters}` : `${tierLabel(tier)} cluster fee was not published in ${regionLabel(region)}`,
    prices: { standard: book },
    quantity: clusters,
    hoursPerMonth: HOURS_PER_MONTH,
    model: "payg",
    riBilling: "monthly",
    followParent: false,
  };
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

async function diskParts(input: {
  region: string;
  currency: string;
  series: DiskSeries;
  size: string;
  redundancy: Redundancy;
  count: number;
  operations: number;
  snapshotGb?: number;
  context: QuoteContext;
}): Promise<BomComponent[]> {
  if (input.series === "premium-v2" || input.series === "ultra") {
    return [await provisionedDisk(input)];
  }
  const product = DISK_PRODUCT[input.series];
  const items = await safeQuery(
    `serviceName eq 'Storage' and armRegionName eq '${escapeOData(input.region)}' and productName eq '${escapeOData(product)}'`,
    input.currency,
    input.context,
    2,
  );
  const meterName = `${input.size} ${input.redundancy} Disk`;
  const disk = items.find((item) => item.meterName === meterName && item.type === "Consumption");
  const reservation = items.find((item) => item.meterName === meterName && item.type === "Reservation" && item.reservationTerm === "1 Year");
  const book: PriceBook = disk
    ? { unit: "month", payg: disk.retailPrice, ri1: reservation?.retailPrice }
    : emptyBook("month");
  const parts: BomComponent[] = [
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
  if (input.operations > 0) {
    const ops = items.find((item) => item.meterName === `${input.size} ${input.redundancy} Disk Operations` && item.type === "Consumption");
    if (ops) {
      parts.push({
        id: randomUUID(),
        label: "Disk operations",
        serviceName: "Storage",
        spec: `${input.operations.toLocaleString("en-US")} operations`,
        prices: { standard: { unit: "usage", payg: ops.retailPrice, usage: input.operations / 10000 } },
        quantity: 1,
        hoursPerMonth: HOURS_PER_MONTH,
        model: "payg",
        riBilling: "monthly",
        followParent: false,
      });
    }
  }
  if ((input.snapshotGb ?? 0) > 0) {
    const snap = items.find((item) => /snapshot/i.test(item.meterName) && item.meterName.includes(input.redundancy) && item.type === "Consumption");
    if (snap) {
      parts.push({
        id: randomUUID(),
        label: "Snapshots",
        serviceName: "Storage",
        spec: `${input.snapshotGb} GiB`,
        prices: { standard: { unit: "usage", payg: snap.retailPrice, usage: input.snapshotGb } },
        quantity: 1,
        hoursPerMonth: HOURS_PER_MONTH,
        model: "payg",
        riBilling: "monthly",
        followParent: false,
      });
    }
  }
  return parts;
}

async function provisionedDisk(input: {
  region: string;
  currency: string;
  series: DiskSeries;
  size: string;
  redundancy: Redundancy;
  count: number;
  context: QuoteContext;
}): Promise<BomComponent> {
  const label = input.series === "ultra" ? "Ultra Disks" : "Premium SSD v2";
  const items = await safeQuery(
    `serviceName eq 'Storage' and armRegionName eq '${escapeOData(input.region)}' and contains(productName, '${escapeOData(label)}')`,
    input.currency,
    input.context,
    2,
  );
  const capacity = items.find((item) => item.type === "Consumption" && /capacity/i.test(item.meterName) &&
    !/confidential|snapshot/i.test(item.meterName) && item.meterName.includes(input.redundancy) && /hour|month/i.test(item.unitOfMeasure));
  const gb = Number(input.size) || 128;
  const measured = capacity ? unitOf(capacity.unitOfMeasure) : "month";
  const book: PriceBook = capacity
    ? measured === "hour"
      ? { unit: "hour", payg: capacity.retailPrice * gb }
      : { unit: "usage", payg: capacity.retailPrice, usage: gb }
    : emptyBook("month");
  return {
    id: randomUUID(),
    label: label,
    serviceName: "Storage",
    spec: `${input.count} × ${gb} GiB ${label} ${input.redundancy}`,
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
    draft,
  });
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
  const consumption = items.find((item) => item.type === "Consumption" && item.skuName.toUpperCase() === sku && !/high availability/i.test(item.meterName));
  const haMeter = items.find((item) => item.type === "Consumption" && /high availability|ha/i.test(item.meterName) && item.skuName.toUpperCase().includes(sku));
  const ri1 = items.find((item) => item.type === "Reservation" && item.reservationTerm === "1 Year");
  const ri3 = items.find((item) => item.type === "Reservation" && item.reservationTerm === "3 Years");
  const chosen = ha && haMeter ? haMeter : consumption;
  const book: PriceBook = chosen
    ? { unit: "hour", payg: chosen.retailPrice, ri1: ri1?.retailPrice, ri3: ri3?.retailPrice }
    : emptyBook();
  const pair = ha && !haMeter;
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
    draft: { ...draft, unitsPerInstance: pair ? 2 : 1 },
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
  const meters = items.filter(item => item.type === "Consumption" && item.unitOfMeasure === "1 GB" &&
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
  const items = await safeQuery(
    `serviceName eq 'Storage' and armRegionName eq '${escapeOData(region)}' and productName eq 'General Block Blob v2'`,
    currency,
    context,
    3,
  );
  const stored = items.filter((item) => item.meterName === `${tier} ${redundancy} Data Stored` && item.type === "Consumption");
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

async function quoteMeter(draft: WorkDraft, currency: string, context: QuoteContext): Promise<BomLine> {
  const region = text(draft.region, "");
  const serviceName = text(draft.serviceName, "");
  const filters = [
    serviceName ? `serviceName eq '${escapeOData(serviceName)}'` : "",
    region && region !== "global" ? `armRegionName eq '${escapeOData(region)}'` : "",
    text(draft.productName) ? `productName eq '${escapeOData(text(draft.productName))}'` : text(draft.productIncludes) ? `contains(productName, '${escapeOData(text(draft.productIncludes))}')` : "",
    text(draft.meterName) ? `meterName eq '${escapeOData(text(draft.meterName))}'` : text(draft.meterIncludes) ? `contains(meterName, '${escapeOData(text(draft.meterIncludes))}')` : "",
    text(draft.skuEquals) ? `skuName eq '${escapeOData(text(draft.skuEquals))}'` : text(draft.sku) ? `contains(skuName, '${escapeOData(text(draft.sku))}')` : text(draft.skuIncludes) ? `contains(skuName, '${escapeOData(text(draft.skuIncludes))}')` : "",
    text(draft.meterId) ? `meterId eq '${escapeOData(text(draft.meterId))}'` : "",
  ].filter(Boolean);
  const items = focusMeters(filters.length ? await safeQuery(filters.join(" and "), currency, context, 3) : [], draft);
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
    const compute = base.find(item => item.type === "Consumption" && item.skuName === sku && item.meterName === "vCore");
    if (!compute || book.payg == null || unitOf(compute.unitOfMeasure) !== "hour" || book.unit !== "hour") {
      return unpricedLine(draft, currency, "Both base SQL compute and zone redundancy rates are required.");
    }
    const rates = bookFromRate(compute);
    book.payg += compute.retailPrice;
    for (const term of ["sp1", "sp3"] as const) {
      const rate = rates[term];
      const addon = book[term];
      if (rate != null && addon != null) book[term] = rate + addon;
      else delete book[term];
    }
  }
  Object.assign(book, sample ? reservationTerms(matchReservation(sample, items)) : {});
  if (sample && book.unit === "hour" && book.rim == null && book.ri1 == null && book.ri3 == null && RESERVABLE_SERVICES.has(sample.serviceName)) {
    Object.assign(book, await lookupReservations(sample, currency, context));
  }
  const dev = bundled ? undefined : items.find((item) => item.type === "DevTestConsumption");
  return baseLine({
    kind: text(draft.kind, "meter"),
    serviceName: sample?.serviceName || serviceName || "Azure service",
    serviceFamily: sample?.serviceFamily || text(draft.serviceFamily, "Other"),
    role: text(draft.role, sample ? `${sample.productName} · ${sample.meterName}` : "Azure meter"),
    group: text(draft.group, sample?.serviceFamily || "Other"),
    notes: text(draft.notes, ""),
    region: region || sample?.armRegionName || "global",
    quantity,
    hoursPerMonth: hours,
    model,
    riBilling: billingOf(draft.riBilling),
    hybridBenefit: draft.hybridBenefit === true ? true : draft.hybridBenefit === false ? false : null,
    spec: sample
      ? [sample.productName, sample.skuName, bundled ? "Base compute + zone redundancy" : meterLabel(sample.skuName, sample.meterName), sample.unitOfMeasure].filter((part, index, parts) => part && parts.indexOf(part) === index).join(" · ")
      : "No matching retail meter was returned for this configuration",
    sku: sample?.armSkuName || text(draft.sku) || null,
    prices: { standard: book, devtest: dev ? { unit: unitOf(dev.unitOfMeasure), payg: dev.retailPrice, usage } : undefined },
    components: [],
    pricedCurrency: currency,
    priceSource: items.length ? "live" : "unpriced",
    draft,
  });
}

/** Reservations sold under another SKU or product than the meter (per-vCore SQL, Foundry PTU). */
async function lookupReservations(sample: RetailItem, currency: string, context: QuoteContext): Promise<ReservationTerms> {
  const base = `serviceName eq '${escapeOData(sample.serviceName)}' and armRegionName eq '${escapeOData(sample.armRegionName)}' and priceType eq 'Reservation'`;
  const byProduct = await safeQuery(`${base} and productName eq '${escapeOData(sample.productName)}'`, currency, context, 1);
  const matched = matchReservation(sample, byProduct);
  if (matched.length) return reservationTerms(matched);
  const byMeter = await safeQuery(`${base} and meterName eq '${escapeOData(sample.meterName)}'`, currency, context, 1);
  return reservationTerms(matchReservation(sample, byMeter));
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
  const fee = items.find((item) => item.type === "Consumption");
  if (!fee) input.context.warnings.push(`Site Recovery did not return a price in ${regionLabel(input.sourceRegion)}.`);
  const parts: BomComponent[] = [
    {
      id: randomUUID(),
      label: "Site Recovery protected instance",
      serviceName: "Azure Site Recovery",
      spec: `Azure Site Recovery · VM replicated to Azure (${regionLabel(input.targetRegion)}) · per VM per month`,
      prices: { standard: fee ? { unit: "month", payg: fee.retailPrice, usage: 1 } : emptyBook("month") },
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

export async function searchMeters(input: { query?: string; serviceName?: string; region?: string; currency: string }): Promise<RetailItem[]> {
  return (await searchMetersWithAge(input)).items;
}

/**
 * Same lookup, plus when Microsoft's answer was fetched. List prices change at most a few times a month,
 * so a lookup is served from the cache for a day before Meridian asks Microsoft again.
 */
export async function searchMetersWithAge(input: { query?: string; serviceName?: string; region?: string; currency: string }): Promise<{ items: RetailItem[]; fetchedAt: string | null; source: "live" | "cache" | "stale" | "none" }> {
  const query = (input.query ?? "").trim();
  const serviceName = (input.serviceName ?? "").trim();
  const region = (input.region ?? "").trim();
  const parts = [
    serviceName ? `serviceName eq '${escapeOData(serviceName)}'` : "",
    region ? `armRegionName eq '${escapeOData(region)}'` : "",
    query ? `(contains(meterName, '${escapeOData(query)}') or contains(productName, '${escapeOData(query)}') or contains(skuName, '${escapeOData(query)}') or contains(armSkuName, '${escapeOData(query)}') or contains(serviceName, '${escapeOData(query)}'))` : "",
  ].filter(Boolean);
  if (!parts.length) return { items: [], fetchedAt: null, source: "none" };
  const result = await queryPrices({ filter: parts.join(" and "), currency: input.currency, maxPages: 2, ttlMs: 24 * 60 * 60 * 1000 });
  return { items: result.items.slice(0, 80), fetchedAt: result.fetchedAt, source: result.source };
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
  return safeQuery(
    `serviceName eq 'Virtual Machines' and armRegionName eq '${escapeOData(region)}' and armSkuName eq '${escapeOData(sku)}'`,
    currency, context, 3,
  );
}

function splitVmBooks(items: RetailItem[]): { linux: PriceSet; windows: PriceSet } {
  const linux = bookForOs(items, "linux");
  const windows = bookForOs(items, "windows");
  return {
    linux,
    windows: { standard: windows.standard, ahb: linux.standard, devtest: windows.devtest ?? linux.devtest },
  };
}

function bookForOs(items: RetailItem[], os: "linux" | "windows"): PriceSet {
  const mine = items.filter((item) => (os === "windows" ? /windows/i.test(item.productName) : !/windows/i.test(item.productName)));
  const standard = emptyBook();
  const devtest = emptyBook();
  for (const item of mine) {
    const tier = /spot/i.test(`${item.skuName} ${item.meterName}`) ? "spot" : /low priority/i.test(`${item.skuName} ${item.meterName}`) ? "low" : "standard";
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
  if (!items.length) return emptyBook("usage");
  const sample = items[0];
  const tiers = items
    .filter((item) => item.type === "Consumption")
    .map((item) => ({ minimum: Number(item.tierMinimumUnits) || 0, price: item.retailPrice }))
    .sort((a, b) => a.minimum - b.minimum);
  const uniqueTiers = dedupeTiers(tiers);
  const unit = unitOf(sample.unitOfMeasure);
  if (uniqueTiers.length > 1) {
    return { unit: "usage", tiers: uniqueTiers, usage, payg: uniqueTiers[0]?.price };
  }
  const book = bookFromRate(sample);
  if (unit === "usage" || unit === "month") book.usage = usage;
  const withPlan = items.find((item) => item.savingsPlan && item.savingsPlan.length);
  if (withPlan?.savingsPlan) {
    for (const plan of withPlan.savingsPlan) {
      if (plan.term === "1 Year") book.sp1 = plan.retailPrice;
      if (plan.term === "3 Years") book.sp3 = plan.retailPrice;
    }
  }
  return book;
}

function dedupeTiers(tiers: { minimum: number; price: number }[]) {
  const map = new Map<number, number>();
  for (const tier of tiers) map.set(tier.minimum, tier.price);
  return [...map.entries()].map(([minimum, price]) => ({ minimum, price })).sort((a, b) => a.minimum - b.minimum);
}

function bookFromRate(item: RetailItem): PriceBook {
  const book: PriceBook = { unit: unitOf(item.unitOfMeasure), payg: item.retailPrice };
  for (const plan of item.savingsPlan ?? []) {
    if (plan.term === "1 Year") book.sp1 = plan.retailPrice;
    if (plan.term === "3 Years") book.sp3 = plan.retailPrice;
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
  let pool = items;
  if (meterName) pool = pool.filter((item) => item.meterName === meterName);
  if (skuEquals) pool = pool.filter((item) => item.skuName === skuEquals || item.armSkuName === skuEquals);
  if (!meterName && !skuEquals && pool.length > 6) {
    const anchor = pool.find((item) => item.type === "Consumption") ?? pool[0];
    pool = pool.filter((item) => item.productName === anchor.productName && (item.skuName === anchor.skuName || item.meterName === anchor.meterName || item.type === "Reservation"));
  }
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
    return result.items;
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
  return "Standard tier";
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

function modelOf(value: unknown): PricingModel {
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
