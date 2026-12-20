import "server-only";
import snapshot from "./azure-sku-regions.json";

const DATA = snapshot as unknown as { generatedAt: string | null; regions: string[]; offered: Record<string, (number | [number, string])[]> };
const KEYS = new Map(Object.keys(DATA.offered).map((name) => [name.toLowerCase(), name]));

export type SkuRegion = { region: string; zones: string[] };

/**
 * Regions where Microsoft offers this size, with availability zones, from the Resource SKUs snapshot.
 * Null when the snapshot doesn't cover the size, so callers never read "not offered anywhere" from missing data.
 */
export function regionsForSku(sku: string): SkuRegion[] | null {
  const key = KEYS.get(sku.toLowerCase());
  if (!key) return null;
  return DATA.offered[key].map((entry) => {
    const [index, zones] = Array.isArray(entry) ? entry : [entry, ""];
    return { region: DATA.regions[index], zones: zones.split("") };
  });
}

export const SKU_REGIONS_AS_OF = DATA.generatedAt;
