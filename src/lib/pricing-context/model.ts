/**
 * Turns Azure Retail Prices API items into a cost model per service: what it is billed by,
 * how prices are tiered, and which purchase options exist. Pure functions, no I/O.
 */

export type RetailLike = {
  serviceName: string;
  serviceFamily: string;
  productName: string;
  skuName: string;
  meterName: string;
  unitOfMeasure: string;
  type: string;
  reservationTerm?: string;
  tierMinimumUnits: number;
  retailPrice: number;
  armRegionName: string;
  armSkuName?: string;
  savingsPlan?: { term: string; retailPrice: number }[];
};

export type MeterRow = {
  serviceName: string;
  serviceFamily: string;
  productName: string;
  skuName: string;
  meterName: string;
  unit: string;
  priceType: string;
  term: string;
  tierMin: number;
  region: string;
  retailUsd: number;
  sp1y: number | null;
  sp3y: number | null;
  armSku: string;
};

export type PricingOptions = {
  payAsYouGo: boolean;
  devTest: boolean;
  reservationTerms: string[];
  savingsPlan: boolean;
  spot: boolean;
  lowPriority: boolean;
  tiered: boolean;
  freeAllowance: boolean;
};

export type ServiceModel = {
  serviceName: string;
  serviceFamily: string;
  meterCount: number;
  productCount: number;
  skuCount: number;
  /** Billing units by how many meters use them, most common first. */
  units: { unit: string; meters: number }[];
  pricing: PricingOptions;
  regional: boolean;
};

const clean = (value: unknown, max = 200) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const money = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value * 1e6) / 1e6 : null);

export function toMeterRow(item: RetailLike): MeterRow | null {
  const serviceName = clean(item.serviceName);
  const retail = money(item.retailPrice);
  if (!serviceName || retail === null) return null;
  const savings = (term: string) => money(item.savingsPlan?.find((plan) => plan.term === term)?.retailPrice);
  return {
    serviceName,
    serviceFamily: clean(item.serviceFamily) || "Other",
    productName: clean(item.productName),
    skuName: clean(item.skuName),
    meterName: clean(item.meterName),
    unit: clean(item.unitOfMeasure, 60),
    priceType: clean(item.type, 40) || "Consumption",
    term: clean(item.reservationTerm, 20),
    tierMin: Number.isFinite(item.tierMinimumUnits) && item.tierMinimumUnits > 0 ? item.tierMinimumUnits : 0,
    region: clean(item.armRegionName, 40),
    retailUsd: retail,
    sp1y: savings("1 Year"),
    sp3y: savings("3 Years"),
    armSku: clean(item.armSkuName, 80),
  };
}

/** The identity of a meter row; rows with the same key are the same price point. */
export function meterKey(row: MeterRow): string {
  return [row.serviceName, row.productName, row.skuName, row.meterName, row.unit, row.priceType, row.term, row.tierMin, row.region].join("\u0000");
}

export function pricingOptions(rows: MeterRow[]): PricingOptions {
  const consumption = rows.filter((row) => row.priceType === "Consumption");
  const isSpot = (row: MeterRow) => /\bspot\b/i.test(row.skuName) || /\bspot\b/i.test(row.meterName);
  const isLow = (row: MeterRow) => /low priority/i.test(row.skuName) || /low priority/i.test(row.meterName);
  const tiersPerMeter = new Map<string, Set<number>>();
  for (const row of consumption) {
    const key = [row.productName, row.skuName, row.meterName, row.unit].join("\u0000");
    const tiers = tiersPerMeter.get(key) ?? new Set<number>();
    tiers.add(row.tierMin);
    tiersPerMeter.set(key, tiers);
  }
  const terms = [...new Set(rows.filter((row) => row.priceType === "Reservation" && row.term).map((row) => row.term))];
  const years = (term: string) => Number.parseFloat(term) || 0;
  return {
    payAsYouGo: consumption.some((row) => !isSpot(row) && !isLow(row)),
    devTest: rows.some((row) => row.priceType === "DevTestConsumption"),
    reservationTerms: terms.sort((a, b) => years(a) - years(b)),
    savingsPlan: rows.some((row) => row.sp1y !== null || row.sp3y !== null),
    spot: consumption.some(isSpot),
    lowPriority: consumption.some(isLow),
    tiered: [...tiersPerMeter.values()].some((tiers) => tiers.size > 1),
    // A zero price on the first tier of a meter that has paid tiers is a free monthly allowance.
    freeAllowance: consumption.some((row) => row.retailUsd === 0 && row.tierMin === 0 && (tiersPerMeter.get([row.productName, row.skuName, row.meterName, row.unit].join("\u0000"))?.size ?? 0) > 1),
  };
}

export function serviceModels(rows: MeterRow[]): ServiceModel[] {
  const byService = new Map<string, MeterRow[]>();
  for (const row of rows) {
    const list = byService.get(row.serviceName) ?? [];
    list.push(row);
    byService.set(row.serviceName, list);
  }
  return [...byService.entries()]
    .map(([serviceName, list]) => {
      const unitCounts = new Map<string, number>();
      for (const row of list) if (row.unit) unitCounts.set(row.unit, (unitCounts.get(row.unit) ?? 0) + 1);
      return {
        serviceName,
        serviceFamily: list[0].serviceFamily,
        meterCount: new Set(list.map((row) => [row.productName, row.skuName, row.meterName].join("\u0000"))).size,
        productCount: new Set(list.map((row) => row.productName)).size,
        skuCount: new Set(list.map((row) => `${row.productName}\u0000${row.skuName}`)).size,
        units: [...unitCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([unit, meters]) => ({ unit, meters })),
        pricing: pricingOptions(list),
        regional: list.some((row) => row.region !== "" && row.region.toLowerCase() !== "global"),
      };
    })
    .sort((a, b) => a.serviceFamily.localeCompare(b.serviceFamily) || a.serviceName.localeCompare(b.serviceName));
}

/** Plain-language lines describing how a service is costed, from its model. */
/** Microsoft writes some count units as a bare number ("10", "10K"): say what they count. */
export function unitLabel(unit: string): string {
  return /^\d+(\.\d+)?[KM]?$/i.test(unit.trim()) ? `${unit.trim()} units` : unit;
}

export function describeModel(model: Pick<ServiceModel, "units" | "pricing" | "regional">): string[] {
  const lines: string[] = [];
  const units = model.units.slice(0, 4).map((entry) => unitLabel(entry.unit));
  if (units.length) lines.push(`Billed per ${units.join(", ")}${model.units.length > 4 ? " and more" : ""}.`);
  const p = model.pricing;
  const options = [
    p.payAsYouGo ? "pay as you go" : "",
    p.reservationTerms.length ? `reservations (${p.reservationTerms.join(", ").toLowerCase()})` : "",
    p.savingsPlan ? "Azure savings plan for compute" : "",
    p.devTest ? "Dev/Test rates" : "",
    p.spot ? "Spot" : "",
    p.lowPriority ? "low priority" : "",
  ].filter(Boolean);
  if (options.length) lines.push(`Purchase options: ${options.join(", ")}.`);
  if (p.tiered) lines.push("Some meters are tiered: the unit price changes as monthly usage grows.");
  if (p.freeAllowance) lines.push("Includes a free monthly allowance before paid tiers start.");
  lines.push(model.regional ? "Prices vary by region." : "Priced globally rather than per region.");
  return lines;
}
