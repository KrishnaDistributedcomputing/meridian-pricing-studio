import type { RetailItem } from "./client";
import { retailTiers } from "./retail-rates";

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
  const meters = new Map<string, RetailItem[]>();
  for (const item of items) {
    if (item.type !== "Consumption") continue;
    const key = [item.currencyCode, item.armRegionName, item.serviceName, item.productName, item.armSkuName,
      item.skuName, item.meterName, item.unitOfMeasure].join("|");
    const group = meters.get(key);
    if (group) group.push(item);
    else meters.set(key, [item]);
  }
  const rows: CatalogRow[] = [];
  for (const group of [...meters.values()].sort((a, b) => spotRank(a[0]) - spotRank(b[0]))) {
    if (rows.length >= limit) break;
    const item = group[0];
    const tiers = retailTiers(group).map(({ minimum, price }) => ({ from: minimum, price }));
    if (!tiers.length) continue;
    // Show the first paid unit and keep any free allowance in the price ladder.
    const headline = tiers.find(tier => tier.price > 0) ?? tiers[0];
    rows.push({
      productName: item.productName,
      skuName: item.skuName,
      meterName: item.meterName,
      unitOfMeasure: item.unitOfMeasure,
      retailPrice: headline.price,
      currencyCode: item.currencyCode,
      armSkuName: item.armSkuName || "",
      armRegionName: item.armRegionName,
      serviceName: item.serviceName,
      tiers: tiers.length > 1 ? tiers : undefined,
    });
  }
  return rows;
}
