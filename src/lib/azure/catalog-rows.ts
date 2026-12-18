import type { RetailItem } from "./client";

function spotRank(item: { skuName?: string; meterName?: string }): number {
  return /spot|low priority/i.test(`${item.skuName ?? ""} ${item.meterName ?? ""}`) ? 1 : 0;
}

export type CatalogRow = {
  productName: string;
  skuName: string;
  meterName: string;
  unitOfMeasure: string;
  retailPrice: number;
  currencyCode: string;
  armSkuName: string;
  armRegionName: string;
  serviceName: string;
  tiers?: { from: number; price: number }[];
};

/**
 * One row per meter. Tiered meters (data transfer, for example) come back from Microsoft as one item per tier;
 * they are folded into a single row with its price ladder instead of looking like duplicates.
 */
export function catalogRows(items: RetailItem[], limit = 60): CatalogRow[] {
  const preferred = items.filter((item) => item.type === "Consumption");
  const source = (preferred.length ? preferred : items.filter((item) => item.type !== "Reservation"))
    .slice()
    .sort((a, b) => spotRank(a) - spotRank(b));
  const rows = new Map<string, CatalogRow>();
  for (const item of source) {
    const key = `${item.productName}|${item.skuName}|${item.meterName}|${item.unitOfMeasure}`;
    const tier = { from: Number(item.tierMinimumUnits) || 0, price: item.retailPrice };
    const row = rows.get(key);
    if (row) {
      if (!row.tiers!.some((t) => t.from === tier.from)) row.tiers!.push(tier);
      continue;
    }
    if (rows.size >= limit) continue;
    rows.set(key, {
      productName: item.productName,
      skuName: item.skuName,
      meterName: item.meterName,
      unitOfMeasure: item.unitOfMeasure,
      retailPrice: item.retailPrice,
      currencyCode: item.currencyCode,
      armSkuName: item.armSkuName || "",
      armRegionName: item.armRegionName,
      serviceName: item.serviceName,
      tiers: [tier],
    });
  }
  return [...rows.values()].map((row) => {
    const tiers = row.tiers!.sort((a, b) => a.from - b.from);
    // Lead with the first paid tier so a free allowance doesn't read as "$0.00".
    const headline = tiers.find((t) => t.price > 0) ?? tiers[0];
    return tiers.length > 1 ? { ...row, retailPrice: headline.price, tiers } : { ...row, retailPrice: tiers[0].price, tiers: undefined };
  });
}
