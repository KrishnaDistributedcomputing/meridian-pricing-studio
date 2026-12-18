import { REGIONS, regionZones, type AzureRegion } from "./azure/regions";
import PRICED_SKUS from "./vm/azure-vm-skus.json";

/** Azure reference data as the app uses it. Safe for client and server. */
export type ReferenceData = {
  regions: AzureRegion[];
  /** region -> logical zone -> physical zone, where an Azure pull has filled it in. */
  zoneMappings: Record<string, Record<string, string>>;
  vmSkus: string[];
  syncedAt: Record<string, { ranAt: string; source: string; rows: number }>;
  from: "database" | "bundled";
};

/** The copy compiled into the app: the seed, and the fallback when the database is unreachable. */
export function bundledReference(): ReferenceData {
  const zoneMappings: ReferenceData["zoneMappings"] = {};
  for (const region of REGIONS) {
    const physical = regionZones(region.id).physical;
    if (Object.keys(physical).length) zoneMappings[region.id] = physical;
  }
  return { regions: REGIONS, zoneMappings, vmSkus: PRICED_SKUS.skus, syncedAt: {}, from: "bundled" };
}

/** Zones of a region from reference data: logical zone numbers and, where known, their physical zone. */
export function zonesIn(reference: ReferenceData, regionId: string): { zones: number[]; physical: Record<string, string> } {
  const count = reference.regions.find((region) => region.id === regionId)?.zones ?? 0;
  return { zones: Array.from({ length: count }, (_, index) => index + 1), physical: reference.zoneMappings[regionId] ?? {} };
}
